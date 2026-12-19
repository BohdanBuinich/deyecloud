import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { formatBuildingTime } from "../../shared/buildingStatus";
import { handleBuildingTelegramWebhook } from "../buildingTelegram";
import card from "../buildingTelegramCard.json";
import { getTelegramStatus, privateActions } from "../telegramMessages";

const group = { id: -1001234567890, type: "supergroup", title: "Будинок" };
const config = { botToken: "123:BOT_TOKEN", groupId: String(group.id), webhookSecret: "webhook_secret" };
const resident = { id: 456, is_bot: false, first_name: "Олена" };
const privateChat = { type: "private", id: resident.id, first_name: resident.first_name };
const bot = { id: 123, is_bot: true, first_name: "Deye", username: "building_test_bot" };
const reading = { soc: 42, socKnown: true, observedAt: 1797688800, battPower: 300, usePower: 800 };
const readStatus = vi.fn(async () => getTelegramStatus(reading, reading.observedAt + 1));
async function telegramResponse(url: string | URL, _options?: RequestInit) {
  if (String(url).endsWith("/getMe")) return Response.json({ ok: true, result: bot });
  if (/\/(sendMessage|answerCallbackQuery|editMessageText)$/.test(String(url))) return Response.json({ ok: true, result: true });
  throw new Error("Unexpected Telegram API call");
}

const api = vi.fn(telegramResponse);

function callback(chat: typeof group | typeof privateChat = group, data = card.checkChargeAction) {
  return {
    update_id: 1,
    callback_query: {
      id: "callback-1",
      from: resident,
      message: { message_id: 1, chat, date: 1, from: bot },
      chat_instance: "test-group",
      data,
    },
  };
}

function command(text: string, chat: typeof group | typeof privateChat = privateChat) {
  return { update_id: 2, message: {
    message_id: 2, from: resident, chat, date: 1, text,
    entities: [{ offset: 0, length: text.length, type: "bot_command" }],
  } };
}

function outgoing() {
  return api.mock.calls.filter(([url]) => !String(url).endsWith("/getMe"))
    .map(([url, options]) => ({ method: String(url).split("/").at(-1), payload: JSON.parse(String(options?.body)) }));
}

function request(update: object, secret: string | null = config.webhookSecret) {
  const headers = new Headers({ "Content-Type": "application/json" });
  if (secret != null) headers.set("X-Telegram-Bot-Api-Secret-Token", secret);
  return new Request("https://monitor.example.com/api/telegram/building", {
    method: "POST",
    headers,
    body: JSON.stringify(update),
  });
}

async function alertText(response: Response): Promise<string> {
  expect(response.status).toBe(200);
  const result = await response.json() as { text: string };
  expect(result).toEqual({
    method: "answerCallbackQuery",
    callback_query_id: "callback-1",
    show_alert: true,
    text: expect.any(String),
  });
  expect([...result.text].length).toBeLessThanOrEqual(200);
  return result.text;
}

describe("building Telegram webhook", () => {
  beforeEach(() => {
    readStatus.mockClear();
    api.mockReset();
    vi.stubGlobal("fetch", api);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([null, "wrong_secret", "wébhook_secret"])("rejects an invalid webhook secret (%s) before touching telemetry or Telegram", async (secret) => {
    const response = await handleBuildingTelegramWebhook(request(callback(), secret), config, readStatus);
    expect(response.status).toBe(401);
    expect(readStatus).not.toHaveBeenCalled();
    expect(api).not.toHaveBeenCalled();
  });

  it.each([
    { label: "another group", update: callback({ ...group, id: group.id - 1 }) },
    { label: "private chat", update: callback({ ...group, type: "private" }) },
    { label: "unknown action", update: callback(group, "unknown") },
    { label: "regular message", update: { update_id: 1, message: { message_id: 1, chat: group, from: resident, date: 1, text: "Вітаю" } } },
    { label: "inline callback", update: { update_id: 1, callback_query: { id: "inline", from: resident, inline_message_id: "inline-message", data: card.checkChargeAction } } },
  ])("ignores $label", async ({ update }) => {
    const response = await handleBuildingTelegramWebhook(request(update), config, readStatus);
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("");
    expect(readStatus).not.toHaveBeenCalled();
  });

  it("returns the current measurement only to the resident who pressed the button, even on redelivery", async () => {
    for (const delivery of [request(callback()), request(callback())]) {
      const text = await alertText(await handleBuildingTelegramWebhook(delivery, config, readStatus));
      expect(text).toBe(`Заряд акумулятора · 42%\nРозряджається\nВимірювання Deye · ${formatBuildingTime(reading.observedAt)} за Києвом`);
    }
    expect(readStatus).toHaveBeenCalledTimes(2);
    expect(api.mock.calls.every(([url]) => String(url).endsWith("/getMe"))).toBe(true);
  });

  it("labels a stale measurement with its original time and last known charge", async () => {
    readStatus.mockResolvedValueOnce(getTelegramStatus(reading, reading.observedAt + 3600));
    const text = await alertText(await handleBuildingTelegramWebhook(request(callback()), config, readStatus));
    expect(text).toBe(`Останній відомий заряд · 42%\nДані застаріли\nВимірювання Deye · ${formatBuildingTime(reading.observedAt)} за Києвом`);
  });

  it("distinguishes an unknown charge from a measured 0%", async () => {
    const zeroReading = { ...reading, soc: 0 };
    readStatus.mockResolvedValueOnce(getTelegramStatus({ ...zeroReading, socKnown: false }, reading.observedAt + 1));
    readStatus.mockResolvedValueOnce(getTelegramStatus(zeroReading, reading.observedAt + 1));
    const text = await alertText(await handleBuildingTelegramWebhook(request(callback()), config, readStatus));
    const zeroText = await alertText(await handleBuildingTelegramWebhook(request(callback()), config, readStatus));
    expect(text).toContain("Даних про заряд немає");
    expect(text).not.toContain("0%");
    expect(zeroText).toContain("Заряд акумулятора · 0%");
  });

  it("reports unavailable telemetry after a read failure without revealing the error", async () => {
    readStatus.mockRejectedValueOnce(new Error("sensitive details"));
    const text = await alertText(await handleBuildingTelegramWebhook(request(callback()), config, readStatus));
    expect(text).toBe("Актуальні дані недоступні");
  });

  it("opens a formatted private status menu without a group or alert permission", async () => {
    const response = await handleBuildingTelegramWebhook(request(command("/start")), {
      botToken: config.botToken, webhookSecret: config.webhookSecret,
    }, readStatus);
    expect(response.status).toBe(200);
    expect(outgoing()).toEqual([{ method: "sendMessage", payload: expect.objectContaining({
      chat_id: resident.id,
      parse_mode: "MarkdownV2",
      text: expect.stringContaining("🟠 Мережевого живлення немає\nЗаряд акумулятора · 42%"),
      reply_markup: { inline_keyboard: [
        [expect.objectContaining({ callback_data: privateActions.status, style: "primary" }), expect.objectContaining({ callback_data: privateActions.battery })],
        [{ text: "↻ Оновити", callback_data: privateActions.status }, { text: "📊 Статистика", url: "https://monitor.example.com/" }],
      ] },
    }) }]);
  });

  it("acknowledges the battery button and edits the same message with a stale snapshot", async () => {
    readStatus.mockResolvedValueOnce(getTelegramStatus(reading, reading.observedAt + 3600));
    const response = await handleBuildingTelegramWebhook(request(callback(privateChat, privateActions.battery)), config, readStatus);
    expect(response.status).toBe(200);
    expect(outgoing()).toEqual([
      { method: "answerCallbackQuery", payload: { callback_query_id: "callback-1" } },
      { method: "editMessageText", payload: expect.objectContaining({
        chat_id: resident.id, message_id: 1, parse_mode: "MarkdownV2",
        text: expect.stringContaining("🕒 Дані застаріли\nОстанній відомий заряд · 42%"),
      }) },
    ]);
    expect(outgoing()[1].payload.text).not.toMatch(/Мережеве|Розряджається/);
  });

  it("accepts repeated taps with an identical screen", async () => {
    api.mockImplementation(async (url, options) => String(url).endsWith("/editMessageText")
      ? Response.json({ ok: false, error_code: 400, description: "Bad Request: message is not modified" })
      : telegramResponse(url, options));
    const response = await handleBuildingTelegramWebhook(request(callback(privateChat, privateActions.status)), config, readStatus);
    expect(response.status).toBe(200);
    expect(outgoing().map(({ method }) => method)).toEqual(["answerCallbackQuery", "editMessageText"]);
  });

  it("shows only the caller their ID and alert eligibility", async () => {
    const response = await handleBuildingTelegramWebhook(request(command("/id")), {
      ...config, alertRecipients: [String(resident.id), "789"],
    }, readStatus);
    expect(response.status).toBe(200);
    expect(outgoing()).toEqual([{ method: "sendMessage", payload: expect.objectContaining({
      chat_id: resident.id, text: "*Ваш Telegram ID*\n`456`\n\nАварійні сповіщення ввімкнено",
    }) }]);
    expect(readStatus).not.toHaveBeenCalled();
  });

  it.each([command("/id", group), command("/start", group), callback(group, privateActions.status)])("keeps private actions out of group chats", async (update) => {
    expect((await handleBuildingTelegramWebhook(request(update), config, readStatus)).status).toBe(200);
    expect(outgoing()).toEqual([]);
    expect(readStatus).not.toHaveBeenCalled();
  });
});
