import { describe, expect, it, vi } from "vitest";
import { station } from "../../../../test/support/sql";
import type { DeyeAlert, Problem } from "../../../shared/contract";
import { TelegramError, type TelegramCall } from "../../telegram/api";
import { queueAlerts } from "./alerts";
import { deliverAlerts, pruneAlerts, recipients } from "./outbox";
import { ALERT_AFTER_S } from "./problems";

const NOW = 1_800_000_000;
const TO = ["101", "202"];
const fault = (id: string, start: number): DeyeAlert => ({
  alertId: id,
  deviceSn: "dev",
  name: "Unknown_fault [A]*.",
  start,
  end: null,
  level: 2,
  impact: 0,
  status: 1,
});

function fixture() {
  const sql = station(NOW - 86_400);
  const tick = (
    elapsed: number,
    o: { soc?: number | null; measuredAt?: number; alarms?: DeyeAlert[]; failed?: boolean; problems?: Problem[] } = {},
  ) => {
    const at = NOW + elapsed;
    const reading = o.failed
      ? null
      : {
          soc: o.soc === undefined ? 90 : o.soc,
          observedAt: o.measuredAt ?? at,
          battPower: 100,
          usePower: 100,
          gridPower: 0,
          gridV: 230,
        };
    return queueAlerts(
      sql,
      { reading, activeAlarms: o.alarms, pollStartedAt: at, problems: o.problems ?? [], lowSoc: 20 },
      TO,
      at,
    );
  };
  const outbox = () =>
    sql.all<{ event_id: string; chat_id: string; text: string; attempts: number; finished_at: number | null }>(
      "SELECT * FROM alert_outbox ORDER BY created_at, event_id, chat_id",
    );
  const ids = () => [...new Set(outbox().map((d) => d.event_id))];
  return { sql, tick, outbox, ids };
}

describe("recipients", () => {
  it("accepts positive, deduplicated user IDs and rejects a malformed list whole", () => {
    expect(recipients(" 101, 202, 101 ")).toEqual(TO);
    for (const v of [undefined, "", "101,-1001234", "101,@user", "101,", "9007199254740992"])
      expect(recipients(v)).toEqual([]);
  });
});

describe("battery", () => {
  it("warns once on a fresh low-battery transition and rearms after a real recharge", () => {
    const { tick, ids, outbox } = fixture();
    tick(0, { soc: 18 }); // silent baseline
    tick(300, { soc: 23 });
    tick(600, { soc: null });
    tick(900, { soc: 0, measuredAt: NOW }); // stale
    expect(ids()).toEqual([]);
    tick(1500, { soc: 18 });
    tick(1560, { soc: 18 });
    tick(1800, { soc: 21 }); // within the margin: still low
    tick(2100, { soc: 18 });
    expect(ids()).toEqual([`battery:${NOW + 1500}`]);
    tick(2400, { soc: 24 });
    tick(2700, { soc: 0 });
    expect(ids()).toHaveLength(2);
    expect(outbox().at(-1)?.text).toContain("Заряд акумулятора · 0%");
  });

  it("writes its state only when low changes", () => {
    const { sql, tick } = fixture();
    tick(0, { soc: 50 });
    const writes = sql.usage().rowsWritten;
    for (let i = 1; i <= 5; i++) tick(i * 60, { soc: 50 });
    expect(sql.usage().rowsWritten).toBe(writes);
  });
});

describe("faults", () => {
  it("queues only new active faults and tolerates a missing alarm list", () => {
    const { tick, outbox } = fixture();
    const old = fault("old", NOW - 300),
      current = fault("new", NOW + 60);
    tick(0, { alarms: [old] });
    tick(300, { alarms: [old, current, { ...current, alertId: "warning", level: 1 }] });
    tick(600);
    tick(900, { alarms: [] });
    tick(1200, { alarms: [old, current] });
    expect(outbox()).toHaveLength(2);
    expect(outbox()[0].text).toContain("Unknown\\_fault \\[A\\]\\*\\.");
    expect(outbox()[0].text).toContain("Початок");
  });
});

describe("collection problems", () => {
  const failing = (since: number): Problem => ({ kind: "collection", since, cause: "deye", detail: "Deye HTTP 502" });

  it("tells the operator once a problem has lasted ALERT_AFTER_S, then once when it ends", () => {
    const { tick, ids, outbox } = fixture();
    const since = NOW - 60;
    tick(0, { failed: true, problems: [failing(since)] });
    tick(ALERT_AFTER_S - 120, { failed: true, problems: [failing(since)] });
    expect(ids()).toEqual([]);
    tick(ALERT_AFTER_S, { failed: true, problems: [failing(since)] });
    tick(ALERT_AFTER_S + 60, { failed: true, problems: [failing(since)] });
    expect(ids()).toEqual([`ops:collection:${since}`]);
    expect(outbox()[0].text).toContain("Дані не збираються");
    expect(outbox()[0].text).toContain("Deye HTTP 502");
    tick(ALERT_AFTER_S + 3600);
    expect(ids()).toEqual([`ops:collection:${since}`, `ops:collection:${since}:ok`]);
    expect(outbox().at(-1)?.text).toContain("Перерва · 1 год 16 хв");
  });

  it("stays quiet about a short problem", () => {
    const { tick, ids } = fixture();
    tick(0, { failed: true, problems: [failing(NOW - 60)] });
    tick(300);
    expect(ids()).toEqual([]);
  });

  it("names a login hold and a frozen inverter", () => {
    const { tick, outbox } = fixture();
    const since = NOW - ALERT_AFTER_S;
    tick(0, {
      failed: true,
      problems: [
        { kind: "collection", since, cause: "login", detail: "password error", until: NOW + 900 },
        { kind: "frozen", since },
      ],
    });
    const texts = outbox().map((d) => d.text);
    expect(texts.some((t) => t.includes("Deye не приймає вхід: password error"))).toBe(true);
    expect(texts.some((t) => t.includes("Дані Deye не оновлюються"))).toBe(true);
  });

  it("queues nothing and stores nothing without recipients", () => {
    const { sql } = fixture();
    const writes = sql.usage().rowsWritten;
    expect(
      queueAlerts(sql, { reading: null, pollStartedAt: NOW, problems: [failing(NOW - 3600)], lowSoc: 20 }, [], NOW),
    ).toBe(0);
    expect(sql.usage().rowsWritten).toBe(writes);
  });
});

describe("deliverAlerts", () => {
  it("honours rate-limit retries and a changed recipient list", async () => {
    const { sql, tick, outbox } = fixture();
    tick(0, { soc: 75 });
    tick(300, { soc: 16 });
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const send = vi.fn<TelegramCall>(async () => true);
    send.mockRejectedValueOnce(new TelegramError(429, "rate limit", 360));
    const call = send as unknown as TelegramCall;
    await deliverAlerts(sql, call, ["101"], NOW + 300);
    expect(send).toHaveBeenCalledExactlyOnceWith("sendMessage", {
      chat_id: "101",
      text: expect.stringContaining("Низький заряд акумулятора"),
      parse_mode: "MarkdownV2",
    });
    await deliverAlerts(sql, call, ["101"], NOW + 600);
    expect(send).toHaveBeenCalledTimes(1);
    await deliverAlerts(sql, call, ["101"], NOW + 960);
    await deliverAlerts(sql, call, ["101"], NOW + 1200);
    expect(send).toHaveBeenCalledTimes(2);
    expect(outbox().map((d) => [d.chat_id, d.attempts, d.finished_at])).toEqual([
      ["101", 2, NOW + 960],
      ["202", 0, null],
    ]);
  });

  it("skips expired deliveries and stops retrying a blocked bot", async () => {
    const { sql, tick, outbox } = fixture();
    tick(0, { soc: 75 });
    tick(300, { soc: 16 });
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const send = vi.fn<TelegramCall>(async () => true);
    send.mockRejectedValueOnce(new TelegramError(403, "blocked", 0));
    const call = send as unknown as TelegramCall;
    await deliverAlerts(sql, call, ["101"], NOW + 300);
    await deliverAlerts(sql, call, ["101"], NOW + 600);
    await deliverAlerts(sql, call, TO, NOW + 300 + 7201);
    expect(send).toHaveBeenCalledTimes(1);
    expect(outbox().map((d) => d.attempts)).toEqual([1, 0]);
  });

  it("forgets deliveries after 180 days", () => {
    const { sql, tick, outbox } = fixture();
    tick(0, { soc: 75 });
    tick(300, { soc: 16 });
    pruneAlerts(sql, NOW + 181 * 86_400);
    expect(outbox()).toEqual([]);
  });
});
