import { describe, expect, it, vi } from "vitest";
import type { DeyeAlert } from "../../../shared/deviceTypes";
import { TelegramError, type TelegramCall } from "../../telegram/api";
import { deliverAlerts, queueAlerts, recipients } from "../alerts";
import { freshStation } from "./helpers";

const NOW = 1_800_000_000;
const TO = ["101", "202"];
const fault = (id: string, start: number): DeyeAlert => ({ alertId: id, deviceSn: "dev", name: "Unknown_fault [A]*.", start, end: null, level: 2, impact: 0, status: 1 });

function fixture() {
  const sql = freshStation();
  const poll = (soc: number, elapsed: number, o: { known?: boolean; measuredAt?: number; alarms?: DeyeAlert[] } = {}) => {
    const at = NOW + elapsed;
    const reading = { soc, socKnown: o.known ?? true, observedAt: o.measuredAt ?? at, battPower: 100, usePower: 100 };
    return queueAlerts(sql, { reading, activeAlarms: o.alarms, pollStartedAt: at }, 20, TO, at);
  };
  const outbox = () => sql.all<{ event_id: string; chat_id: string; text: string; attempts: number; finished_at: number | null }>(
    "SELECT * FROM alert_outbox ORDER BY created_at, chat_id");
  return { sql, poll, outbox };
}

describe("recipients", () => {
  it("accepts positive, deduplicated user IDs and rejects a malformed list whole", () => {
    expect(recipients(" 101, 202, 101 ")).toEqual(TO);
    for (const v of [undefined, "", "101,-1001234", "101,@user", "101,", "9007199254740992"]) expect(recipients(v)).toEqual([]);
  });
});

describe("queueAlerts", () => {
  it("warns once on a fresh low-battery transition and rearms after a real recharge", () => {
    const { poll, outbox } = fixture();
    poll(18, 0);                                        // silent baseline
    poll(23, 300);
    poll(0, 600, { known: false });
    poll(0, 900, { measuredAt: NOW });                  // stale
    poll(0, 1200, { measuredAt: NOW + 300 });           // old despite a later poll
    expect(outbox()).toEqual([]);
    poll(18, 1500);
    poll(18, 1500);
    poll(21, 1800);
    poll(18, 2100);
    expect(outbox().map((d) => [d.chat_id, d.event_id])).toEqual(TO.map((id) => [id, `battery:${NOW + 1500}`]));
    poll(24, 2400);
    poll(0, 2700);
    expect(outbox()).toHaveLength(4);
    expect(outbox().at(-1)?.text).toContain("Заряд акумулятора · 0%");
  });

  it("queues only new active faults and tolerates a missing alarm list", () => {
    const { poll, outbox } = fixture();
    const old = fault("old", NOW - 300), current = fault("new", NOW + 60);
    poll(90, 0, { alarms: [old] });
    poll(90, 300, { alarms: [old, current, { ...current, alertId: "warning", level: 1 }] });
    poll(90, 600);
    poll(90, 900, { alarms: [] });
    poll(90, 1200, { alarms: [old, current] });
    expect(outbox()).toHaveLength(2);
    expect(outbox()[0].text).toContain("Unknown\\_fault \\[A\\]\\*\\.");
    expect(outbox()[0].text).toContain("Початок");
  });
});

describe("deliverAlerts", () => {
  it("honours rate-limit retries and a changed recipient list", async () => {
    const { sql, poll, outbox } = fixture();
    poll(75, 0);
    poll(16, 300);
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const send = vi.fn(async (_m: string, _p: object): Promise<unknown> => true);
    send.mockRejectedValueOnce(new TelegramError(429, "rate limit", 360));
    const call = send as unknown as TelegramCall;
    await deliverAlerts(sql, call, ["101"], NOW + 300);
    expect(send).toHaveBeenCalledExactlyOnceWith("sendMessage", { chat_id: "101", text: expect.stringContaining("Низький заряд акумулятора"), parse_mode: "MarkdownV2" });
    await deliverAlerts(sql, call, ["101"], NOW + 600);
    expect(send).toHaveBeenCalledTimes(1);
    await deliverAlerts(sql, call, ["101"], NOW + 960);
    await deliverAlerts(sql, call, ["101"], NOW + 1200);
    expect(send).toHaveBeenCalledTimes(2);
    expect(outbox().map((d) => [d.chat_id, d.attempts, d.finished_at])).toEqual([["101", 2, NOW + 960], ["202", 0, null]]);
  });

  it("skips expired deliveries and stops retrying a blocked bot", async () => {
    const { sql, poll, outbox } = fixture();
    poll(75, 0);
    poll(16, 300);
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const send = vi.fn(async (_m: string, _p: object): Promise<unknown> => true);
    send.mockRejectedValueOnce(new TelegramError(403, "blocked", 0));
    const call = send as unknown as TelegramCall;
    await deliverAlerts(sql, call, ["101"], NOW + 300);
    await deliverAlerts(sql, call, ["101"], NOW + 600);
    await deliverAlerts(sql, call, TO, NOW + 300 + 7201);
    expect(send).toHaveBeenCalledTimes(1);
    expect(outbox().map((d) => d.attempts)).toEqual([1, 0]);
  });
});
