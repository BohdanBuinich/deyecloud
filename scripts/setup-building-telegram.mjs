import card from "../src/worker/telegram/card.json" with { type: "json" };

class SetupError extends Error {}

/** One Bot API call; Telegram's error text stays private (it can echo request details). */
function botApi(token) {
  return async (method, params = {}) => {
    const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(params), signal: AbortSignal.timeout(8000),
    });
    const body = await res.json().catch(() => null);
    if (!body?.ok) throw new Error(`Telegram ${method} failed`);
    return body.result;
  };
}

function required(name, pattern) {
  const value = process.env[name];
  if (!value || (pattern && !pattern.test(value))) throw new SetupError(`Set a valid ${name}.`);
  return value;
}

function httpsUrl(name, value = required(name)) {
  const url = URL.canParse(value) ? new URL(value) : null;
  if (!url || url.protocol !== "https:" || url.username || url.password) {
    throw new SetupError(`Set ${name} to an HTTPS URL without credentials.`);
  }
  return url;
}

async function run() {
  const command = process.argv[2];
  if (command !== "webhook" && command !== "card") {
    throw new SetupError("Usage: node scripts/setup-building-telegram.mjs webhook|card");
  }

  const token = required("TELEGRAM_BUILDING_BOT_TOKEN", /^\d+:[A-Za-z0-9_-]+$/);
  const call = botApi(token);

  if (command === "webhook") {
    const url = process.env.TELEGRAM_BUILDING_WEBHOOK_URL
      ? httpsUrl("TELEGRAM_BUILDING_WEBHOOK_URL")
      : new URL("/api/telegram/building", httpsUrl("WORKER_URL"));
    if (url.pathname !== "/api/telegram/building" || url.search || url.hash) {
      throw new SetupError("The webhook URL must end in /api/telegram/building.");
    }
    const secret = required("TELEGRAM_BUILDING_WEBHOOK_SECRET", /^[A-Za-z0-9_-]{1,256}$/);
    const bot = await call("getMe");
    if (bot.can_read_all_group_messages) throw new SetupError("Enable Privacy Mode in BotFather first.");

    await call("setWebhook", { url: url.href, allowed_updates: ["message", "callback_query"], secret_token: secret });
    await call("setMyCommands", { commands: [
      { command: "start", description: "Відкрити меню будинку" },
      { command: "status", description: "Переглянути стан живлення" },
      { command: "id", description: "Показати Telegram ID і стан сповіщень" },
    ], scope: { type: "all_private_chats" } });
    const webhook = await call("getWebhookInfo");
    if (webhook.url !== url.href || !["message", "callback_query"].every((update) => webhook.allowed_updates?.includes(update))) {
      throw new SetupError("Telegram did not confirm the webhook URL and allowed updates.");
    }
    console.log("Telegram webhook and private chat commands verified.");
    return;
  }

  const groupId = required("TELEGRAM_BUILDING_GROUP_ID", /^-[1-9]\d*$/);
  const statsUrl = httpsUrl("TELEGRAM_BUILDING_STATISTICS_URL", process.env.TELEGRAM_BUILDING_STATISTICS_URL || required("WORKER_URL"));
  const group = await call("getChat", { chat_id: groupId });
  if ((group.type !== "group" && group.type !== "supergroup") || String(group.id) !== groupId
    || group.username || group.active_usernames?.length) {
    throw new SetupError("TELEGRAM_BUILDING_GROUP_ID must identify the private building group.");
  }

  const keyboard = { inline_keyboard: [
    [{ text: card.chargeButton, callback_data: card.checkChargeAction, style: "primary" }],
    [{ text: card.statisticsButton, url: statsUrl.href }],
  ] };
  const message = await call("sendMessage", {
    chat_id: groupId, text: `*${card.title}*`, parse_mode: "MarkdownV2", reply_markup: keyboard, disable_notification: true,
  });
  console.log(`Card sent as message ${message.message_id}. Pin it in the group.`);
}

run().catch((error) => {
  // Telegram client errors can contain request details. Only print local configuration errors.
  console.error(error instanceof SetupError ? error.message : "Telegram rejected the setup request or could not be reached.");
  process.exitCode = 1;
});
