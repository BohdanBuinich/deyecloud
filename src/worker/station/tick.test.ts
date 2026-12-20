import { describe, expect, it, vi } from "vitest";
import { fakeDeye, type DeyeRoutes } from "../../../test/support/deye";
import { station } from "../../../test/support/sql";
import type { StationEnv } from "./config";
import type { TelegramCall } from "../telegram/api";
import { collectNow, runTick, type LiveOut, type TickDeps } from "./tick";

const NOW = 1_797_000_000;
const ENV = { DEYE_STATION_ID: "7", TELEGRAM_ALERT_USER_IDS: "101" } as StationEnv;

function setup(over: DeyeRoutes = {}) {
  const sql = station();
  let clock = NOW;
  const { deye, calls } = fakeDeye(sql, {
    "/station/latest": () => ({ success: true, stationDataItems: [{ lastUpdateTime: clock - 30, consumptionPower: 800, batterySOC: 15, batteryPower: 300 }] }),
    "/station/device": { success: true, deviceListItems: [] },
    "/station/history": { success: true, stationDataItems: [] },
    ...over,
  }, () => clock);
  const order: string[] = [];
  const telegram = vi.fn<TelegramCall>(async () => true);
  const live = {
    collected: vi.fn<LiveOut["collected"]>((_t, previousTs) => { order.push(`collected:${previousTs}`); }),
    dayChanged: vi.fn<LiveOut["dayChanged"]>(() => { order.push("dayChanged"); }),
  };
  const deps: TickDeps = { sql, env: ENV, zone: "Europe/Kyiv", now: () => clock, deye, telegram, live, rearm: (at) => { order.push(`rearm:${at - clock}`); } };
  // Jobs would ask Deye for history; mark them all done.
  for (const name of ["prune", "gap", "settle", "month", "battery", "batteryConfig"]) sql.run("INSERT INTO jobs (name, next_run) VALUES (?, ?)", name, NOW + 86_400 * 30);
  return { sql, deps, order, live, telegram, calls, advance: (s: number) => { clock += s; } };
}

describe("runTick", () => {
  it("re-arms before it collects", async () => {
    const { deps, order } = setup({ "/station/latest": () => { order.push("collect"); return new Error("down"); } });
    await runTick(deps);
    expect(order.slice(0, 2)).toEqual(["rearm:60", "collect"]);
  });

  it("records a Deye failure and tells pages nothing", async () => {
    const { deps, sql, live } = setup({ "/station/latest": { success: false, msg: "Deye is down" } });
    await runTick(deps);
    expect(sql.one("SELECT last_error, last_error_at FROM health")).toEqual({ last_error: expect.stringContaining("Deye is down"), last_error_at: NOW });
    expect(live.collected).not.toHaveBeenCalled();
  });

  it("tells pages what they hold before the new sample", async () => {
    const { deps, order, advance } = setup();
    await runTick(deps);
    advance(180);
    await runTick(deps);
    const first = Math.floor((NOW - 30) / 60) * 60;
    expect(order.filter((o) => o.startsWith("collected"))).toEqual(["collected:null", `collected:${first}`]);
  });

  it("says what each collection found, for the log", async () => {
    const { deps } = setup();
    expect(await runTick(deps)).toEqual({ outcome: "stored" });
    expect(await runTick(deps)).toEqual({ outcome: "same" });
    const old = setup({ "/station/latest": { success: true, stationDataItems: [{ lastUpdateTime: NOW - 3600, consumptionPower: 800, batterySOC: 50 }] } });
    expect(await runTick(old.deps)).toEqual({ outcome: "frozen" });
    const failing = setup({ "/station/latest": { success: false, msg: "Deye is down" } });
    expect(await runTick(failing.deps)).toEqual({ outcome: "failed" });
  });

  it("runs the gap job when samples stopped for longer than the stale threshold", async () => {
    const { deps, sql, calls, advance } = setup();
    await runTick(deps);
    advance(3600);
    await runTick(deps);
    expect(calls).toContain("/station/history");
    expect(sql.one<{ state: string }>("SELECT state FROM jobs WHERE name = 'gap'")?.state).toContain("\"from\"");
  });

  it("sends a low-battery alert once a baseline exists", async () => {
    const { deps, telegram, advance } = setup();
    await runTick(deps);
    expect(telegram).not.toHaveBeenCalled();
    deps.sql.run("UPDATE alert_state SET battery_low = 0");
    advance(60);
    await runTick(deps);
    expect(telegram).toHaveBeenCalledWith("sendMessage", expect.objectContaining({ chat_id: "101" }));
  });
});

describe("collectNow", () => {
  it("collects at most once a minute", async () => {
    const { deps, advance } = setup();
    expect(await collectNow(deps)).toEqual({ ok: true, observedAt: NOW - 30 });
    advance(20);
    expect(await collectNow(deps)).toEqual({ ok: false, retryAfter: 40 });
  });
});
