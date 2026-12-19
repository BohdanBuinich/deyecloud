import { Api, InlineKeyboard } from "grammy";
import card from "../src/worker/buildingTelegramCard.json" with { type: "json" };

class SetupError extends Error {}

function required(name, pattern) {
  const value = process.env[name];
  if (!value || (pattern && !pattern.test(value))) throw new SetupError(`Set a valid ${name}.`);
  return value;
}

function httpsUrl(name) {
  const value = required(name);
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
  const api = new Api(token, { fetch });

  if (command === "webhook") {
    const url = httpsUrl("TELEGRAM_BUILDING_WEBHOOK_URL");
    if (url.pathname !== "/api/telegram/building" || url.search || url.hash) {
      throw new SetupError("The webhook URL must end in /api/telegram/building.");
    }
    const secret = required("TELEGRAM_BUILDING_WEBHOOK_SECRET", /^[A-Za-z0-9_-]{1,256}$/);
    const bot = await api.getMe();
    if (bot.can_read_all_group_messages) throw new SetupError("Enable Privacy Mode in BotFather first.");

    await api.setWebhook(url.href, { allowed_updates: ["callback_query"], secret_token: secret });
    console.log("Webhook registered for button callbacks.");
    return;
  }

  const groupId = required("TELEGRAM_BUILDING_GROUP_ID", /^-[1-9]\d*$/);
  const statsUrl = httpsUrl("TELEGRAM_BUILDING_STATISTICS_URL");
  const group = await api.getChat(groupId);
  if ((group.type !== "group" && group.type !== "supergroup") || String(group.id) !== groupId
    || group.username || group.active_usernames?.length) {
    throw new SetupError("TELEGRAM_BUILDING_GROUP_ID must identify the private building group.");
  }

  const keyboard = new InlineKeyboard()
    .text(card.chargeButton, card.checkChargeAction).row()
    .url(card.statisticsButton, statsUrl.href);
  const message = await api.sendMessage(groupId, card.title, {
    reply_markup: keyboard,
    disable_notification: true,
  });
  console.log(`Card sent as message ${message.message_id}. Pin it in the group.`);
}

run().catch((error) => {
  // Telegram client errors can contain request details. Only print local configuration errors.
  console.error(error instanceof SetupError ? error.message : "Telegram rejected the setup request or could not be reached.");
  process.exitCode = 1;
});
