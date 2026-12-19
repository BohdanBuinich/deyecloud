import { Bot, webhookCallback } from "grammy/web";
import { formatBuildingCharge, formatBuildingTime, type getBuildingStatus } from "../shared/buildingStatus";
import { buildingCopy } from "../shared/locales/building";
import card from "./buildingTelegramCard.json";
import { timingSafeEq } from "./timingSafeEq";

interface TelegramConfig {
  botToken: string;
  groupId: string;
  webhookSecret: string;
}

type BuildingStatus = ReturnType<typeof getBuildingStatus>;
let botIdentity: { token: string; info: Bot["botInfo"] } | undefined;

function formatStatus(status: BuildingStatus): string {
  if (status.observedAt == null) return buildingCopy.unavailable;

  const stale = status.freshness === "stale";
  const chargeLabel = stale ? buildingCopy.reportedCharge : buildingCopy.battery;
  const lines = [status.charge == null ? buildingCopy.unknownCharge : `${chargeLabel} · ${formatBuildingCharge(status.charge)}%`];
  if (stale) lines.push(buildingCopy.stale);
  if (status.flow) lines.push(buildingCopy[status.flow]);
  lines.push(buildingCopy.observation(formatBuildingTime(status.observedAt)));
  return lines.join("\n");
}

export async function handleBuildingTelegramWebhook(
  request: Request,
  config: TelegramConfig,
  readStatus: () => Promise<BuildingStatus>,
): Promise<Response> {
  if (request.method !== "POST") return new Response(null, { status: 405, headers: { Allow: "POST" } });

  const secret = request.headers.get("X-Telegram-Bot-Api-Secret-Token") ?? "";
  if (!config.webhookSecret || !timingSafeEq(secret, config.webhookSecret)) {
    return new Response(null, { status: 401 });
  }

  const bot = new Bot(config.botToken, {
    botInfo: botIdentity?.token === config.botToken ? botIdentity.info : undefined,
    client: { canUseWebhookReply: (method) => method === "answerCallbackQuery" },
  });
  bot.callbackQuery(card.checkChargeAction, async (ctx) => {
    const chat = ctx.callbackQuery.message?.chat;
    if ((chat?.type !== "group" && chat?.type !== "supergroup") || String(chat.id) !== config.groupId) return;
    if (chat.type === "supergroup" && chat.username) return;

    let status: BuildingStatus | null = null;
    try {
      status = await readStatus();
    } catch {
      // Keep telemetry read failures out of the resident's alert.
    }
    await ctx.answerCallbackQuery({
      text: status ? formatStatus(status) : buildingCopy.unavailable,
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
