import { describe, expect, it, vi } from "vitest";
import { fakeDeye, type DeyeRoutes } from "../../../../test/support/deye";
import { NOW } from "../../../../test/support/readings";
import { station } from "../../../../test/support/sql";
import { KYIV } from "../../../shared/siteTime";
import type { TelegramCall } from "../../telegram/api";
import type { StationEnv } from "../config";
import { Collector, type CollectorDeps, type LiveOut } from "./collector";

const ENV = { DEYE_STATION_ID: "7", TELEGRAM_ALERT_USER_IDS: "101" } as StationEnv;

function setup(over: DeyeRoutes = {}) {
  const sql = station();
  let clock = NOW;
  const { deye, calls } = fakeDeye(
    sql,
    {
      "/station/latest": () => ({
        success: true,
        lastUpdateTime: clock - 30,
        consumptionPower: 800,
        batterySOC: 15,
        batteryPower: 300,
      }),
      "/station/device": { success: true, deviceListItems: [] },
      "/station/history": { success: true, stationDataItems: [] },
      ...over,
    },
    () => clock,
  );
  const order: string[] = [];
  const telegram = vi.fn<TelegramCall>(async () => true);
  const live = {
    collected: vi.fn<LiveOut["collected"]>((_t, previousTs) => {
      order.push(`collected:${previousTs}`);
    }),
    dayChanged: vi.fn<LiveOut["dayChanged"]>(() => {
      order.push("dayChanged");
    }),
    forecastChanged: vi.fn<LiveOut["forecastChanged"]>(() => {
      order.push("forecastChanged");
    }),
  };
  const deps: CollectorDeps = { sql, env: ENV, zone: KYIV, now: () => clock, deye, telegram, live };
  const collector = new Collector(deps);
  const run = () =>
    collector.run((at) => {
      order.push(`rearm:${at - clock}`);
    });
  // Jobs would ask Deye for history; mark them all done.
  for (const name of ["prune", "gap", "settle", "month", "battery", "cutoff"])
    sql.run("INSERT INTO jobs (name, next_run) VALUES (?, ?)", name, NOW + 86_400 * 30);
  return {
    sql,
    collector,
    run,
    order,
    live,
    telegram,
    calls,
    advance: (s: number) => {
      clock += s;
    },
  };
}

describe("Collector.run", () => {
  it("re-arms before it collects", async () => {
    const { run, order } = setup({
      "/station/latest": () => {
        order.push("collect");
        return new Error("down");
      },
    });
    await run();
    expect(order.slice(0, 2)).toEqual(["rearm:60", "collect"]);
  });

  it("rolls back the whole reading if grid reconstruction fails, then retries it", async () => {
    const { run, sql, live, advance } = setup({
      "/station/history": {
        success: true,
        stationDataItems: [{ year: 2026, month: 12, day: 11, consumptionValue: 7 }],
      },
    });
    sql.exec(
      "CREATE TRIGGER reject_span BEFORE INSERT ON grid_spans BEGIN SELECT RAISE(ABORT, 'cannot store span'); END",
    );
    expect(await run()).toBe("failed");
    expect(sql.one("SELECT * FROM reading")).toBeNull();
    expect(sql.one("SELECT * FROM samples")).toBeNull();
    expect(sql.one("SELECT last_poll_ok, last_error FROM health")).toEqual({
      last_poll_ok: null,
      last_error: expect.stringContaining("cannot store span"),
    });
    expect(live.collected).not.toHaveBeenCalled();
    sql.exec("DROP TRIGGER reject_span");
    advance(60);
    expect(await run()).toBe("stored");
    expect(sql.one("SELECT * FROM grid_spans")).not.toBeNull();
    expect(sql.one("SELECT use FROM daily WHERE day = '2026-12-11'")).toEqual({ use: 7 });
  });

  it("includes corrected past samples when the inverter reports an earlier minute", async () => {
    const times = [NOW - 30, NOW - 210];
    const { run, advance, live } = setup({
      "/station/latest": () => ({
        success: true,
        lastUpdateTime: times.shift(),
        consumptionPower: 800,
        batterySOC: 60,
      }),
    });
    await run();
    advance(240);
    await run();
    expect(live.collected).toHaveBeenLastCalledWith(NOW + 240, Math.floor((NOW - 210) / 60) * 60);
  });

  it("records a Deye failure and tells pages nothing", async () => {
    const { run, sql, live } = setup({ "/station/latest": { success: false, msg: "Deye is down" } });
    await run();
    expect(sql.one("SELECT last_error, last_error_at FROM health")).toEqual({
      last_error: expect.stringContaining("Deye is down"),
      last_error_at: NOW,
    });
    expect(live.collected).not.toHaveBeenCalled();
  });

  it("tells pages what they hold before the new sample", async () => {
    const { run, order, advance } = setup();
    await run();
    advance(180);
    await run();
    const first = Math.floor((NOW - 30) / 60) * 60;
    expect(order.filter((o) => o.startsWith("collected"))).toEqual(["collected:null", `collected:${first}`]);
  });

  it("tells pages what a job learned for the forecast without waiting for a reading", async () => {
    const { run, sql, order, advance } = setup();
    await run();
    advance(60);
    sql.run("UPDATE jobs SET next_run = 0 WHERE name = 'battery'");
    expect(await run()).toBe("waiting");
    advance(60);
    await run();
    expect(order.filter((o) => !o.startsWith("rearm"))).toEqual(["collected:null", "forecastChanged"]);
  });

  it("asks Deye only when a new reading can be there", async () => {
    const { run, calls, advance } = setup();
    const found: string[] = [];
    for (let minute = 0; minute < 7; minute++) {
      found.push(await run());
      advance(60);
    }
    expect(found).toEqual(["stored", "waiting", "waiting", "stored", "waiting", "waiting", "stored"]);
    expect(calls.filter((path) => path === "/station/latest")).toHaveLength(3);
  });

  it("says what each collection found, for the log", async () => {
    const { run, advance } = setup({
      "/station/latest": { success: true, lastUpdateTime: NOW - 30, consumptionPower: 800, batterySOC: 50 },
    });
    expect(await run()).toBe("stored");
    advance(180);
    expect(await run()).toBe("same");
    const old = setup({
      "/station/latest": { success: true, lastUpdateTime: NOW - 3600, consumptionPower: 800, batterySOC: 50 },
    });
    expect(await old.run()).toBe("frozen");
    const failing = setup({ "/station/latest": { success: false, msg: "Deye is down" } });
    expect(await failing.run()).toBe("failed");
  });

  it("runs the gap job when samples stopped for longer than the stale threshold", async () => {
    const { run, sql, calls, advance } = setup();
    await run();
    advance(3600);
    await run();
    expect(calls).toContain("/station/history");
    expect(sql.one<{ state: string }>("SELECT state FROM jobs WHERE name = 'gap'")?.state).toContain('"from"');
  });

  it("sends a low-battery alert once a baseline exists", async () => {
    const { sql, run, telegram, advance } = setup();
    await run();
    expect(telegram).not.toHaveBeenCalled();
    sql.run("UPDATE alert_state SET battery_low = 0");
    advance(60);
    await run();
    expect(telegram).toHaveBeenCalledWith("sendMessage", expect.objectContaining({ chat_id: "101" }));
  });
});
