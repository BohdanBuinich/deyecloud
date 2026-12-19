import { Bot, GrammyError, InlineKeyboard, webhookCallback } from "grammy/web";
import card from "./buildingTelegramCard.json";
import { groupChargePopup, privateActions, privateStatusMessage, telegramMarkdown, type TelegramStatus, type TelegramView } from "./telegramMessages";
import { timingSafeEq } from "./timingSafeEq";

interface TelegramConfig {
  botToken: string;
  groupId?: string;
  statisticsUrl?: string;
  alertRecipients?: readonly string[];
  webhookSecret: string;
}

export function privateKeyboard(view: TelegramView, statisticsUrl: string) {
  const keyboard = new InlineKeyboard().text("⚡ Живлення", privateActions.status);
  if (view === "status") keyboard.primary();
  keyboard.text("🔋 Акумулятор", privateActions.battery);
  if (view === "battery") keyboard.primary();
  return keyboard.row().text("↻ Оновити", privateActions[view]).url("📊 Статистика", statisticsUrl);
}

let botIdentity: { token: string; info: Bot["botInfo"] } | undefined;

function dashboardUrl(request: Request, configured?: string): string {
  if (configured && URL.canParse(configured)) {
    const url = new URL(configured);
    if (url.protocol === "https:" && !url.username && !url.password) return url.href;
  }
  return new URL("/", request.url).href;
}

export async function handleBuildingTelegramWebhook(
  request: Request,
  config: TelegramConfig,
  readStatus: () => Promise<TelegramStatus>,
): Promise<Response> {
  if (request.method !== "POST") return new Response(null, { status: 405, headers: { Allow: "POST" } });

  const secret = request.headers.get("X-Telegram-Bot-Api-Secret-Token") ?? "";
  if (!config.webhookSecret || !timingSafeEq(secret, config.webhookSecret)) {
    return new Response(null, { status: 401 });
  }

  const bot = new Bot(config.botToken, {
    botInfo: botIdentity?.token === config.botToken ? botIdentity.info : undefined,
    client: { timeoutSeconds: 8, canUseWebhookReply: (method) => method === "answerCallbackQuery" },
  });
  const statisticsUrl = dashboardUrl(request, config.statisticsUrl);
  const status = () => readStatus().catch(() => null);
  const formatView = async (view: TelegramView) => ({
    text: privateStatusMessage(view, await status()),
    options: { ...telegramMarkdown, reply_markup: privateKeyboard(view, statisticsUrl) },
  });

  const privateChats = bot.chatType("private");
  privateChats.command(["start", "status"], async (ctx) => {
    const screen = await formatView("status");
    await ctx.reply(screen.text, screen.options);
  });
  privateChats.command("id", async (ctx) => {
    const authorized = config.alertRecipients?.includes(String(ctx.from.id));
    const detail = authorized ? "Аварійні сповіщення ввімкнено" : "Аварійні сповіщення вимкнено";
    await ctx.reply(`*Ваш Telegram ID*\n\`${ctx.from.id}\`\n\n${detail}`, telegramMarkdown);
  });

  for (const view of ["status", "battery"] as const) {
    privateChats.callbackQuery(privateActions[view], async (ctx) => {
      // Acknowledge immediately so the button stops spinning while D1 is read.
      await bot.api.answerCallbackQuery(ctx.callbackQuery.id).catch((error: unknown) => {
        if (!(error instanceof GrammyError && error.error_code === 400)) throw error;
      });
      const screen = await formatView(view);
      try {
        await ctx.editMessageText(screen.text, screen.options);
      } catch (error) {
        // Tapping the active button refreshes. Telegram rejects identical edits.
        if (!(error instanceof GrammyError && error.error_code === 400 && error.description.includes("message is not modified"))) throw error;
      }
    });
  }

  bot.callbackQuery(card.checkChargeAction, async (ctx) => {
    const chat = ctx.callbackQuery.message?.chat;
    if ((chat?.type !== "group" && chat?.type !== "supergroup") || String(chat.id) !== config.groupId) return;
    if (chat.type === "supergroup" && chat.username) return;

    await ctx.answerCallbackQuery({
      text: groupChargePopup(await status()),
      show_alert: true,
    });
  });

  try {
    const response = await webhookCallback(bot, "cloudflare-mod")(request);
    botIdentity = { token: config.botToken, info: bot.botInfo };
    return response;
  } catch {
    return new Response(null, { status: 503 });
  }
}
