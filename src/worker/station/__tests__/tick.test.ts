import { describe, expect, it, vi } from "vitest";
import type { StationEnv } from "../config";
import type { LiveMessage } from "../live";
import { collectNow, runTick, type TickDeps } from "../tick";
import { fakeDeye, freshStation, type DeyeRoutes } from "./helpers";

const NOW = 1_797_000_000;
const ENV = { DEYE_STATION_ID: "7", TELEGRAM_ALERT_USER_IDS: "101" } as StationEnv;

const routes = (clock: () => number): DeyeRoutes => ({
  "/station/latest": () => ({ success: true, stationDataItems: [{ lastUpdateTime: clock() - 30, consumptionPower: 800, batterySOC: 15, batteryPower: 300 }] }),
  "/station/device": { success: true, deviceListItems: [] },
  "/station/history": { success: true, stationDataItems: [] },
});

function setup(over: DeyeRoutes = {}) {
  const sql = freshStation();
  let clock = NOW;
  const { deye } = fakeDeye(sql, { ...routes(() => clock), ...over }, () => clock);
  const order: string[] = [];
  const sent: LiveMessage[] = [];
  const telegram = vi.fn(async () => true);
  const deps: TickDeps = {
    sql, env: ENV, zone: "Europe/Kyiv", now: () => clock, deye, telegram,
    hub: { accept: () => new Response(null), broadcast: (m) => { order.push(`broadcast:${m.type}`); sent.push(m); } },
    rearm: (at) => { order.push(`rearm:${at - clock}`); },
  };
  // Jobs would ask Deye for history; mark them all done for these tests.
  for (const name of ["prune", "gap", "settle", "month", "battery", "batteryConfig"]) {
    sql.run("INSERT INTO jobs (name, next_run) VALUES (?, ?)", name, NOW + 86_400 * 30);
  }
  return { sql, deps, order, sent, telegram, advance: (s: number) => { clock += s; } };
}

describe("runTick", () => {
  it("rearm happens before collect", async () => {
    const { deps, order } = setup({ "/station/latest": () => { order.push("collect"); return new Error("down"); } });
    await runTick(deps);
    expect(order.slice(0, 2)).toEqual(["rearm:60", "collect"]);
  });

  it("deye failure records health error and broadcasts nothing", async () => {
    const { deps, sql, sent } = setup({ "/station/latest": { success: false, msg: "Deye is down" } });
    await runTick(deps);
    expect(sql.one("SELECT last_error, last_error_at FROM health")).toEqual({ last_error: expect.stringContaining("Deye is down"), last_error_at: NOW });
    expect(sent).toEqual([]);
  });

  it("tick broadcasts new points", async () => {
    const { deps, sent, advance } = setup();
    await runTick(deps);
    advance(60);
    await runTick(deps);
    expect(sent.map((m) => m.type)).toEqual(["tick", "tick"]);
    const last = sent[1] as Extract<LiveMessage, { type: "tick" }>;
    expect(last.points.map((p) => p.ts)).toEqual([Math.floor((NOW + 30) / 60) * 60]);
    expect(last.status.reading?.soc).toBe(15);
  });

  it("schedules the gap job when the previous sample is stale", async () => {
    const { deps, sql, advance } = setup();
    await runTick(deps);
    advance(3600);
    sql.run("UPDATE jobs SET next_run = ? WHERE name = 'gap'", NOW + 86_400 * 30);
    const ranGap = vi.spyOn(deps.deye, "post");
    await runTick(deps);
    expect(ranGap.mock.calls.some(([path]) => path === "/station/history")).toBe(true);
    expect(sql.one<{ state: string }>("SELECT state FROM jobs WHERE name = 'gap'")?.state).toContain("\"from\"");
  });

  it("queues and sends a low-battery alert once the baseline exists", async () => {
    const { deps, telegram, advance } = setup();
    await runTick(deps); // 15 % baseline: no alert
    expect(telegram).not.toHaveBeenCalled();
    deps.sql.run("UPDATE alert_state SET battery_low = 0");
    advance(60);
    await runTick(deps);
    expect(telegram).toHaveBeenCalledWith("sendMessage", expect.objectContaining({ chat_id: "101" }));
  });
});

describe("collectNow", () => {
  it("runs at most once a minute", async () => {
    const { deps, advance } = setup();
    expect(await collectNow(deps)).toEqual({ ok: true, observedAt: NOW - 30 });
    advance(20);
    expect(await collectNow(deps)).toEqual({ ok: false, retryAfter: 40 });
  });
});
