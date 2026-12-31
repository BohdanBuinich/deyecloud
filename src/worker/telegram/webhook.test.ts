import { describe, expect, it, vi } from "vitest";
import { getBuildingStatus } from "../../shared/buildingStatus";
import type { TelegramCall } from "./api";
import { TelegramError } from "./api";
import card from "./card.json";
import { timeText, privateActions } from "./messages";
import { handleWebhook, type WebhookConfig } from "./webhook";

const group = { id: -1001234567890, type: "supergroup", title: "Будинок" };
const resident = { id: 456, is_bot: false, first_name: "Олена" };
const privateChat = { type: "private", id: resident.id, first_name: resident.first_name };
const reading = { soc: 42, observedAt: 1797688800, battPower: 300, usePower: 800, gridPower: null, gridV: null };
const config: WebhookConfig = { groupId: String(group.id), recipients: [] };

function setup(status = () => getBuildingStatus(reading, reading.observedAt + 1)) {
  const sent: { method: string; params: any }[] = [];
  const call = vi.fn<TelegramCall>(async (method, params) => {
    sent.push({ method, params });
    return true;
  });
  const read = vi.fn<typeof status>(status);
  return { sent, call, read };
}

const callback = (chat: object = group, data = card.checkChargeAction) => ({
  update_id: 1,
  callback_query: {
    id: "callback-1",
    from: resident,
    message: { message_id: 1, chat, date: 1 },
    chat_instance: "x",
    data,
  },
});
const command = (text: string, chat: object = privateChat) => ({
  update_id: 2,
  message: {
    message_id: 2,
    from: resident,
    chat,
    date: 1,
    text,
    entities: [{ offset: 0, length: text.split(" ")[0].length, type: "bot_command" }],
  },
});

const request = (update: object) =>
  new Request("https://monitor.example.com/api/telegram/building", { method: "POST", body: JSON.stringify(update) });

async function popup(res: Response) {
  expect(res.status).toBe(200);
  const body = await res.json<{ text: string }>();
  expect(body).toEqual({
    method: "answerCallbackQuery",
    callback_query_id: "callback-1",
    show_alert: true,
    text: expect.any(String),
  });
  expect(body.text.length).toBeLessThanOrEqual(200); // UTF-16 units: at least the character count
  return body.text;
}

describe("Telegram webhook", () => {
  it.each([
    ["another group", callback({ ...group, id: group.id - 1 })],
    ["a public supergroup", callback({ ...group, username: "public_house" })],
    ["a private chat", callback({ ...group, type: "private" })],
    ["an unknown action", callback(group, "unknown")],
    [
      "a regular message",
      { update_id: 1, message: { message_id: 1, chat: group, from: resident, date: 1, text: "Вітаю" } },
    ],
    [
      "an inline callback",
      {
        update_id: 1,
        callback_query: { id: "i", from: resident, inline_message_id: "m", data: card.checkChargeAction },
      },
    ],
  ])("ignores %s", async (_label, update) => {
    const { call, read } = setup();
    const res = await handleWebhook(request(update), config, read, call);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("");
    expect(read).not.toHaveBeenCalled();
    expect(call).not.toHaveBeenCalled();
  });

  it("answers the group card button with a popup for the presser only", async () => {
    const { call, read } = setup();
    const text = await popup(await handleWebhook(request(callback()), config, read, call));
    expect(text).toBe(
      `Заряд акумулятора · 42%\nРозряджається\nВимірювання Deye · ${timeText(reading.observedAt)} за Києвом`,
    );
    expect(call).not.toHaveBeenCalled();
  });

  it("labels a stale measurement and hides read errors", async () => {
    const stale = setup(() => getBuildingStatus(reading, reading.observedAt + 3600));
    expect(await popup(await handleWebhook(request(callback()), config, stale.read, stale.call))).toBe(
      `Останній відомий заряд · 42%\nДані застаріли\nВимірювання Deye · ${timeText(reading.observedAt)} за Києвом`,
    );
    const broken = setup(() => {
      throw new Error("sensitive details");
    });
    expect(await popup(await handleWebhook(request(callback()), config, broken.read, broken.call))).toBe(
      "Актуальні дані недоступні",
    );
  });

  it("distinguishes an unknown charge from a measured 0%", async () => {
    const unknown = setup(() => getBuildingStatus({ ...reading, soc: null }, reading.observedAt + 1));
    const zero = setup(() => getBuildingStatus({ ...reading, soc: 0 }, reading.observedAt + 1));
    expect(await popup(await handleWebhook(request(callback()), config, unknown.read, unknown.call))).toContain(
      "Даних про заряд немає",
    );
    expect(await popup(await handleWebhook(request(callback()), config, zero.read, zero.call))).toContain(
      "Заряд акумулятора · 0%",
    );
  });

  it("opens the private status menu on /start and /status@bot", async () => {
    for (const text of ["/start", "/status@building_test_bot"]) {
      const { call, read, sent } = setup();
      expect((await handleWebhook(request(command(text)), config, read, call)).status).toBe(200);
      expect(sent).toEqual([
        {
          method: "sendMessage",
          params: expect.objectContaining({
            chat_id: resident.id,
            parse_mode: "MarkdownV2",
            text: expect.stringContaining("🟠 Мережевого живлення немає\nЗаряд акумулятора · 42%"),
            reply_markup: {
              inline_keyboard: [
                [
                  expect.objectContaining({ callback_data: privateActions.status, style: "primary" }),
                  { text: "🔋 Акумулятор", callback_data: privateActions.battery },
                ],
                [
                  { text: "↻ Оновити", callback_data: privateActions.status },
                  { text: "📊 Статистика", url: "https://monitor.example.com/" },
                ],
              ],
            },
          }),
        },
      ]);
    }
  });

  it("acknowledges the battery button and edits the same message", async () => {
    const { call, read, sent } = setup(() => getBuildingStatus(reading, reading.observedAt + 3600));
    await handleWebhook(request(callback(privateChat, privateActions.battery)), config, read, call);
    expect(sent.map((s) => s.method)).toEqual(["answerCallbackQuery", "editMessageText"]);
    expect(sent[0].params).toEqual({ callback_query_id: "callback-1" });
    expect(sent[1].params).toMatchObject({
      chat_id: resident.id,
      message_id: 1,
      parse_mode: "MarkdownV2",
      text: expect.stringContaining("🕒 Дані застаріли\nОстанній відомий заряд · 42%"),
    });
    expect(sent[1].params.reply_markup.inline_keyboard[0][1].style).toBe("primary");
  });

  it("accepts a repeated tap on an identical screen", async () => {
    const { read, sent } = setup();
    const call = (async (method: string, params: object) => {
      sent.push({ method, params });
      if (method === "editMessageText") throw new TelegramError(400, "Bad Request: message is not modified", 0);
      return true;
    }) as TelegramCall;
    const res = await handleWebhook(request(callback(privateChat, privateActions.status)), config, read, call);
    expect(res.status).toBe(200);
  });

  it("asks Telegram to redeliver when sending fails", async () => {
    const { read } = setup();
    const call = (async () => {
      throw new TelegramError(500, "Internal", 0);
    }) as TelegramCall;
    expect((await handleWebhook(request(command("/start")), config, read, call)).status).toBe(503);
  });

  it("shows the caller their ID and whether alerts reach them", async () => {
    const { call, read, sent } = setup();
    await handleWebhook(request(command("/id")), { ...config, recipients: ["456", "789"] }, read, call);
    expect(sent).toEqual([
      {
        method: "sendMessage",
        params: expect.objectContaining({
          chat_id: resident.id,
          text: "*Ваш Telegram ID*\n`456`\n\nАварійні сповіщення ввімкнено",
        }),
      },
    ]);
    expect(read).not.toHaveBeenCalled();
  });

  it.each([command("/id", group), command("/start", group), callback(group, privateActions.status)])(
    "keeps private actions out of groups",
    async (update) => {
      const { call, read } = setup();
      expect((await handleWebhook(request(update), config, read, call)).status).toBe(200);
      expect(call).not.toHaveBeenCalled();
      expect(read).not.toHaveBeenCalled();
    },
  );
});

describe("timeText", () => {
  it("is Kyiv time in winter and summer", () => {
    expect(timeText(Date.parse("2026-12-19T16:30:00Z") / 1000)).toContain("18:30");
    expect(timeText(Date.parse("2026-07-19T16:30:00Z") / 1000)).toContain("19:30");
  });
});
