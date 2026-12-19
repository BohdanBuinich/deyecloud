import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DeyeAlert } from "../../shared/deviceTypes";
import type { Env } from "../env";
import { ensureSchema } from "../schema";
import { deliverTelegramAlerts, queueTelegramAlerts, telegramAlertRecipients } from "../telegramAlerts";

const now = 1_800_000_000;
const recipients = ["101", "202"];
const token = "100:TEST_TOKEN";

async function fixture() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec("CREATE TABLE meta (k TEXT PRIMARY KEY, v TEXT); INSERT INTO meta VALUES ('schema_v','5'), ('existing','kept');");
  const DB = {
    prepare(sql: string) {
      const bind = (...args: SQLInputValue[]) => ({
        bind,
        first: () => sqlite.prepare(sql).get(...args) ?? null,
        all: () => ({ results: sqlite.prepare(sql).all(...args) }),
        run: () => ({ meta: sqlite.prepare(sql).run(...args) }),
      });
      return bind();
    },
    batch(statements: D1PreparedStatement[]) {
      sqlite.exec("BEGIN");
      try {
        const results = statements.map((statement) => statement.run());
        sqlite.exec("COMMIT");
        return results;
      } catch (error) {
        sqlite.exec("ROLLBACK");
        throw error;
      }
    },
  } as unknown as D1Database;
  await ensureSchema({ DB } as Env);
  const deliveries = () => sqlite.prepare("SELECT * FROM telegram_alert_delivery ORDER BY created_at, chat_id").all();
  const poll = (soc: number, elapsed: number, options: { known?: boolean; measuredAt?: number; alarms?: DeyeAlert[] } = {}) => {
    const at = now + elapsed;
    const reading = { soc, socKnown: options.known ?? true, observedAt: options.measuredAt ?? at, battPower: 100, usePower: 100 };
    return queueTelegramAlerts(DB, { reading, activeAlarms: options.alarms, pollStartedAt: at }, 20, recipients, at);
  };
  return { DB, sqlite, deliveries, poll };
}

const fault = (id: string, start: number): DeyeAlert => ({
  alertId: id, deviceSn: "test-device", name: "Unknown_fault [A]*.", start, end: null, level: 2, impact: 0, status: 1,
});

function telegramApi() {
  const send = vi.fn((_payload: { chat_id: string; text: string; parse_mode: string }) => Response.json({ ok: true, result: { message_id: 1 } }));
  vi.stubGlobal("fetch", async (_input: string | URL, options: RequestInit) => send(JSON.parse(String(options.body))));
  return send;
}

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("scheduled Telegram alerts", () => {
  it("migrates an existing database and isolates the allowlist to positive, deduplicated user IDs", async () => {
    const { sqlite, deliveries } = await fixture();
    expect(sqlite.prepare("SELECT v FROM meta WHERE k='existing'").get()?.v).toBe("kept");
    expect(sqlite.prepare("SELECT v FROM meta WHERE k='schema_v'").get()?.v).toBe("6");
    expect(deliveries()).toEqual([]);
    expect(telegramAlertRecipients(" 101, 202, 101 ")).toEqual(recipients);
    for (const value of [undefined, "", "101,-1001234", "101,@user", "101,", "9007199254740992"]) {
      expect(telegramAlertRecipients(value)).toEqual([]);
    }
  });

  it("warns once on a fresh low-battery transition and rearms only after a meaningful recharge", async () => {
    const { poll, deliveries } = await fixture();
    await poll(18, 0);                                              // Silent startup baseline.
    await poll(23, 300);
    await poll(0, 600, { known: false });
    await poll(0, 900, { measuredAt: now });                        // Stale.
    await poll(0, 1200, { measuredAt: now + 300 });                  // Old despite a later poll.
    expect(deliveries()).toEqual([]);
    await Promise.all([poll(18, 1500), poll(18, 1500)]);             // Concurrent copies of the same poll.
    await poll(21, 1800);
    await poll(18, 2100);
    expect(deliveries().map(({ chat_id, event_id }) => [chat_id, event_id])).toEqual(recipients.map((id) => [id, `battery:${now + 1500}`]));
    await poll(24, 2400);
    await poll(0, 2700);                                           // A real measured 0% is valid.
    expect(deliveries()).toHaveLength(4);
    expect(deliveries().at(-1)?.message).toContain("Заряд акумулятора · 0%");
  });

  it("queues only new active Deye faults and tolerates an unavailable or incomplete alarm list", async () => {
    const { poll, deliveries } = await fixture();
    const old = fault("old", now - 300);
    const current = fault("new", now + 60);
    await poll(90, 0, { alarms: [old] });
    await poll(90, 300, { alarms: [old, current, { ...current, alertId: "warning", level: 1 }] });
    await poll(90, 600);
    await poll(90, 900, { alarms: [] });
    await poll(90, 1200, { alarms: [old, current] });
    expect(deliveries()).toHaveLength(2);
    expect(deliveries()[0].message).toContain("Unknown\\_fault \\[A\\]\\*\\.");
    expect(deliveries()[0].message).toContain("Початок");
  });

  it("claims deliveries once and honors rate-limit retries and a changed recipient list", async () => {
    const { DB, poll, deliveries } = await fixture();
    await poll(75, 0);
    await poll(16, 300);
    const send = telegramApi();
    send.mockReturnValueOnce(Response.json({ ok: false, error_code: 429, description: "rate limit", parameters: { retry_after: 360 } }));
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await Promise.all([
      deliverTelegramAlerts(DB, token, [recipients[0]], now + 300),
      deliverTelegramAlerts(DB, token, [recipients[0]], now + 300),
    ]);
    expect(send).toHaveBeenCalledExactlyOnceWith({ chat_id: "101", text: expect.stringContaining("Низький заряд акумулятора"), parse_mode: "MarkdownV2" });
    await deliverTelegramAlerts(DB, token, [recipients[0]], now + 600);
    expect(send).toHaveBeenCalledTimes(1);
    await deliverTelegramAlerts(DB, token, [recipients[0]], now + 900);
    await deliverTelegramAlerts(DB, token, [recipients[0]], now + 1200);
    expect(send).toHaveBeenCalledTimes(2);
    expect(deliveries().map(({ chat_id, attempts, finished_at }) => [chat_id, attempts, finished_at])).toEqual([
      ["101", 2, now + 900], ["202", 0, null],
    ]);
  });

  it("skips expired deliveries and stops retrying a blocked bot", async () => {
    const { DB, poll, deliveries } = await fixture();
    await poll(75, 0);
    await poll(16, 300);
    const send = telegramApi();
    send.mockReturnValueOnce(Response.json({ ok: false, error_code: 403, description: "blocked" }));
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await deliverTelegramAlerts(DB, token, [recipients[0]], now + 300);
    await deliverTelegramAlerts(DB, token, [recipients[0]], now + 600);
    await deliverTelegramAlerts(DB, token, recipients, now + 300 + 7200);
    expect(send).toHaveBeenCalledTimes(1);
    expect(deliveries().map(({ attempts }) => attempts)).toEqual([1, 0]);
  });
});
