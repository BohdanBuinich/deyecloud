/* The building bot's setup.

     npm run telegram:webhook   registers the webhook and the private commands
     npm run telegram:card      posts the group's status card, to be pinned by hand */
import card from "../src/worker/telegram/card.json" with { type: "json" };
import { main, readProduction, type Telegram } from "./production.ts";

const UPDATES = ["message", "callback_query"];
const COMMANDS = [
  { command: "start", description: "Відкрити меню будинку" },
  { command: "status", description: "Переглянути стан живлення" },
  { command: "id", description: "Показати Telegram ID і стан сповіщень" },
];

/** One Bot API call. An error names only the method: Telegram's own text can echo the request. */
const botApi = (token: string) => async <T>(method: string, params: object = {}): Promise<T> => {
  const body = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(params), signal: AbortSignal.timeout(8000),
  }).then((res) => res.json() as Promise<{ ok: boolean; result: T }>).catch(() => null);
  if (!body?.ok) throw new Error(`Telegram refused ${method} or could not be reached.`);
  return body.result;
};

export async function registerWebhook({ token, webhook, webhookSecret }: Telegram): Promise<void> {
  const call = botApi(token);
  const bot = await call<{ can_read_all_group_messages?: boolean }>("getMe");
  if (bot.can_read_all_group_messages) throw new Error("Enable Privacy Mode in BotFather first.");
  await call("setWebhook", { url: webhook.href, allowed_updates: UPDATES, secret_token: webhookSecret });
  await call("setMyCommands", { commands: COMMANDS, scope: { type: "all_private_chats" } });
  const stored = await call<{ url: string; allowed_updates?: string[] }>("getWebhookInfo");
  if (stored.url !== webhook.href || !UPDATES.every((update) => stored.allowed_updates?.includes(update))) {
    throw new Error("Telegram did not confirm the webhook URL and its updates.");
  }
  console.log("Telegram webhook and private commands verified.");
}

async function postCard({ token, groupId, statistics }: Telegram): Promise<void> {
  if (!groupId || !/^-[1-9]\d*$/.test(groupId)) throw new Error("Set TELEGRAM_BUILDING_GROUP_ID to the group's negative chat ID.");
  const call = botApi(token);
  const group = await call<{ id: number; type: string; username?: string; active_usernames?: string[] }>("getChat", { chat_id: groupId });
  if (!["group", "supergroup"].includes(group.type) || String(group.id) !== groupId || group.username || group.active_usernames?.length) {
    throw new Error("TELEGRAM_BUILDING_GROUP_ID must be the building's private group.");
  }
  const { message_id } = await call<{ message_id: number }>("sendMessage", {
    chat_id: groupId, text: `*${card.title}*`, parse_mode: "MarkdownV2", disable_notification: true,
    reply_markup: { inline_keyboard: [
      [{ text: card.chargeButton, callback_data: card.checkChargeAction, style: "primary" }],
      [{ text: card.statisticsButton, url: statistics.href }],
    ] },
  });
  console.log(`Card sent as message ${message_id}. Pin it in the group.`);
}

if (import.meta.main) await main(async () => {
  const action = { webhook: registerWebhook, card: postCard }[process.argv[2] ?? ""];
  if (!action) throw new Error("Usage: node scripts/telegram.ts webhook|card");
  const { telegram } = readProduction();
  if (!telegram) throw new Error("Set TELEGRAM_BUILDING_BOT_TOKEN and TELEGRAM_BUILDING_WEBHOOK_SECRET.");
  await action(telegram);
});
