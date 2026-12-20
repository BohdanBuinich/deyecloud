/* The building bot's webhook. Private chats get a status menu (/start, /status, /id and
   its buttons); the pinned card in the configured private group answers "check charge"
   with a popup only the presser sees. Everything else is acknowledged and ignored. */
import { sameSecret } from "../crypto";
import type { TelegramCall } from "./api";
import { TelegramError } from "./api";
import card from "./card.json";
import { groupChargePopup, markdown, privateActions, privateKeyboard, privateStatusMessage, type TelegramStatus, type TelegramView } from "./messages";

export interface WebhookConfig {
  secret: string;
  groupId?: string;
  statisticsUrl?: string;
  recipients: readonly string[];
}

interface Chat { id: number; type: string; username?: string }
interface Update {
  message?: { message_id: number; chat: Chat; from?: { id: number }; text?: string; entities?: { type: string; offset: number; length: number }[] };
  callback_query?: { id: string; from: { id: number }; data?: string; message?: { message_id: number; chat: Chat } };
}

export const TELEGRAM_PATH = "/api/telegram/building";
export const TELEGRAM_SECRET_HEADER = "X-Telegram-Bot-Api-Secret-Token";

const ok = () => new Response(null, { status: 200 });

function dashboardUrl(request: Request, configured?: string): string {
  if (configured && URL.canParse(configured)) {
    const url = new URL(configured);
    if (url.protocol === "https:" && !url.username && !url.password) return url.href;
  }
  return new URL("/", request.url).href;
}

function commandOf(message: NonNullable<Update["message"]>): string | null {
  const entity = message.entities?.find((e) => e.type === "bot_command" && e.offset === 0);
  return entity && message.text ? message.text.slice(1, entity.length).split("@")[0].toLowerCase() : null;
}

const viewOf = (data?: string): TelegramView | null =>
  data === privateActions.status ? "status" : data === privateActions.battery ? "battery" : null;

export async function handleWebhook(request: Request, cfg: WebhookConfig, readStatus: () => TelegramStatus | null, call: TelegramCall): Promise<Response> {
  if (request.method !== "POST") return new Response(null, { status: 405, headers: { Allow: "POST" } });
  if (!cfg.secret || !sameSecret(request.headers.get(TELEGRAM_SECRET_HEADER) ?? "", cfg.secret)) return new Response(null, { status: 401 });
  const update = await request.json().catch(() => null) as Update | null;
  if (!update) return ok();
  const status = () => { try { return readStatus(); } catch { return null; } };
  const screen = (view: TelegramView) => ({ text: privateStatusMessage(view, status()), ...markdown,
    reply_markup: privateKeyboard(view, dashboardUrl(request, cfg.statisticsUrl)) });

  try {
    const message = update.message;
    if (message?.chat.type === "private") {
      const command = commandOf(message);
      if (command === "start" || command === "status") await call("sendMessage", { chat_id: message.chat.id, ...screen("status") });
      else if (command === "id" && message.from) {
        const detail = cfg.recipients.includes(String(message.from.id)) ? "Аварійні сповіщення ввімкнено" : "Аварійні сповіщення вимкнено";
        await call("sendMessage", { chat_id: message.chat.id, text: `*Ваш Telegram ID*\n\`${message.from.id}\`\n\n${detail}`, ...markdown });
      }
      return ok();
    }

    const query = update.callback_query;
    const chat = query?.message?.chat;
    if (!query || !chat) return ok();
    const view = viewOf(query.data);
    if (view && chat.type === "private") {
      // Acknowledge first, so the button stops spinning while the screen is built.
      await call("answerCallbackQuery", { callback_query_id: query.id }).catch((e) => { if (!(e instanceof TelegramError && e.code === 400)) throw e; });
      await call("editMessageText", { chat_id: chat.id, message_id: query.message!.message_id, ...screen(view) }).catch((e) => {
        // Tapping the active button refreshes; Telegram refuses an identical edit.
        if (!(e instanceof TelegramError && e.code === 400 && e.description.includes("message is not modified"))) throw e;
      });
      return ok();
    }
    const inGroup = (chat.type === "group" || chat.type === "supergroup") && String(chat.id) === cfg.groupId && !chat.username;
    if (query.data === card.checkChargeAction && inGroup) {
      return Response.json({ method: "answerCallbackQuery", callback_query_id: query.id, show_alert: true, text: groupChargePopup(status()) });
    }
    return ok();
  } catch {
    return new Response(null, { status: 503 });
  }
}
