import { describe, expect, it, vi } from "vitest";
import { dayBounds, siteHourStart } from "../../../shared/siteTime";
import { JOBS, runDueJobs } from ".";
import { readBatteryConfig } from "../device/batteryConfig";
import { analyseBattery, batteryJob, readBatteryHealth } from "./battery";
import { batteryConfigJob } from "./batteryConfig";
import { gapJob, noteGap, type PendingGap } from "./gap";
import { monthJob, type MonthState } from "./month";
import { pruneJob } from "./prune";
import { settleJob, type SettleState } from "./settle";
import { readJob } from "./store";
import type { HistoryOps, Job, JobContext } from "./types";
import type { Sql } from "../storage/sql";
import { station as freshStation } from "../../../../test/support/sql";
import { fakeDeye } from "../../../../test/support/deye";

const ZONE = "Europe/Kyiv";
const at = (iso: string) => Math.floor(Date.parse(iso) / 1000);

function context(sql: Sql, now: number, over: Partial<JobContext["history"]> = {}): JobContext {
  return {
    sql, deye: fakeDeye(sql, {}).deye, now, zone: ZONE, sn: null,
    history: { refillDays: vi.fn<HistoryOps["refillDays"]>(async () => ({ totalsDays: [] })), refreshMonth: vi.fn<HistoryOps["refreshMonth"]>(async () => ({ gaps: [] })), ...over },
  };
}

describe("runDueJobs", () => {
  const job = (name: string, run: Job<number>["run"]): Job<number> => ({ name, initial: 0, run });

  it("runs a job that has never run, stores its state and next run", async () => {
    const sql = freshStation();
    const ran = await runDueJobs(context(sql, 1000), [job("a", async (_c, s) => ({ state: s + 1, next: 5000 }))]);
    expect(ran).toEqual(["a"]);
    expect(readJob(sql, "a")).toMatchObject({ next_run: 5000, state: 1, last_error: null });
  });

  it("skips a job until it is due", async () => {
    const sql = freshStation();
    const run = vi.fn<(c: JobContext, s: number) => Promise<{ state: number; next: number }>>(async (_c, s) => ({ state: s + 1, next: 5000 }));
    await runDueJobs(context(sql, 1000), [job("a", run)]);
    await runDueJobs(context(sql, 4999), [job("a", run)]);
    await runDueJobs(context(sql, 5000), [job("a", run)]);
    expect(run).toHaveBeenCalledTimes(2);
    expect(readJob(sql, "a")?.state).toBe(2);
  });

  it("failing job records last_error, others run", async () => {
    const sql = freshStation();
    const ran = await runDueJobs(context(sql, 1000), [
      job("bad", async () => { throw new Error("boom"); }),
      job("good", async () => ({ state: 1, next: 2000 })),
    ]);
    expect(ran).toEqual(["bad", "good"]);
    expect(readJob(sql, "bad")).toMatchObject({ last_error: "boom", next_run: 1600, state: 0 });
    expect(readJob(sql, "good")).toMatchObject({ last_error: null, state: 1 });
  });

  it("knows every job by a unique name", () => {
    expect(new Set(JOBS.map((j) => j.name)).size).toBe(JOBS.length);
    expect(JOBS.map((j) => j.name).sort()).toEqual(["battery", "batteryConfig", "gap", "month", "prune", "settle"]);
  });
});

describe("gap job", () => {
  const t = at("2026-12-10T12:00:00+02:00");

  it("is scheduled at once by noteGap and widens a pending gap", () => {
    const sql = freshStation();
    noteGap(sql, t - 7200, t - 3600, t);
    noteGap(sql, t - 3000, t, t + 60);
    expect(readJob(sql, "gap")).toMatchObject({ next_run: t + 60, state: { from: t - 7200, to: t, at: 0, until: t + 60 + 86_400 } });
  });

  it("refills while empty, waits an hour between tries, clears once filled", async () => {
    const sql = freshStation();
    const refillDays = vi.fn<HistoryOps["refillDays"]>(async () => ({ totalsDays: [] }));
    const gap: PendingGap = { from: t - 3600, to: t, at: 0, until: t + 86_400 };
    const first = await gapJob.run(context(sql, t, { refillDays }), gap);
    expect(refillDays).toHaveBeenCalledWith("2026-12-10", "2026-12-10");
    expect(first).toEqual({ state: { ...gap, at: t }, next: t + 3600 });
    expect((await gapJob.run(context(sql, t + 60, { refillDays }), first.state)).next).toBe(t + 3600);
    for (let ts = t - 3420; ts < t; ts += 180) sql.run("INSERT INTO samples (ts) VALUES (?)", ts);
    expect((await gapJob.run(context(sql, t + 3600, { refillDays }), first.state)).state).toBeNull();
    expect(refillDays).toHaveBeenCalledTimes(1);
  });

  it("gives up after 24 hours", async () => {
    const sql = freshStation();
    const out = await gapJob.run(context(sql, t + 86_401), { from: t - 3600, to: t, at: t, until: t + 86_400 });
    expect(out.state).toBeNull();
  });

  it("keeps the gap when the refill fails", async () => {
    const sql = freshStation();
    const refillDays = vi.fn<HistoryOps["refillDays"]>(async () => { throw new Error("deye down"); });
    const out = await gapJob.run(context(sql, t, { refillDays }), { from: t - 3600, to: t, at: 0, until: t + 86_400 });
    expect(out.state).toMatchObject({ at: t });
  });

  it("drops the part older than the days Deye can still give", async () => {
    const sql = freshStation();
    const refillDays = vi.fn<HistoryOps["refillDays"]>(async () => ({ totalsDays: [] }));
    const out = await gapJob.run(context(sql, t, { refillDays }), { from: t - 30 * 86_400, to: t, at: 0, until: t + 86_400 });
    expect(refillDays).toHaveBeenCalledWith("2026-12-04", "2026-12-10");
    expect(out.state?.from).toBe(siteHourStart("2026-12-04", 0, ZONE));
  });
});

describe("settle job", () => {
  it("month end: missing after midnight, hourly retry, final once Deye answers after 08:00", async () => {
    const sql = freshStation();
    let published = false;
    const asked: string[] = [];
    const refillDays = vi.fn<HistoryOps["refillDays"]>(async (d) => { asked.push(d); return { totalsDays: published ? [d] : [] }; });
    const t0 = at("2026-11-01T00:05:00+02:00");
    let s: SettleState | null = null;
    const step = async (now: number) => { const r = await settleJob.run(context(sql, now, { refillDays }), s); s = r.state; return r; };
    expect((await step(t0)).next).toBe(t0 + 3600);
    expect(s).toMatchObject({ day: "2026-10-31", done: false });
    published = true;
    const morning = await step(at("2026-11-01T07:41:00+02:00"));
    expect(morning.next).toBe(at("2026-11-01T08:00:00+02:00"));
    const final = await step(at("2026-11-01T08:00:00+02:00"));
    expect(s).toMatchObject({ done: true });
    expect(final.next).toBe(dayBounds("2026-11-01", ZONE)[1] + 300);
    expect(asked).toEqual(["2026-10-31", "2026-10-31", "2026-10-31"]);
  });

  it("settles the prior calendar day after a 25-hour DST day", async () => {
    const sql = freshStation();
    const refillDays = vi.fn<HistoryOps["refillDays"]>(async (d) => ({ totalsDays: [d] }));
    await settleJob.run(context(sql, at("2026-10-25T22:05:00Z"), { refillDays }), null);
    expect(refillDays).toHaveBeenCalledWith("2026-10-25", "2026-10-25");
  });

  it("a failing refill counts as missing and is retried", async () => {
    const sql = freshStation();
    const refillDays = vi.fn<HistoryOps["refillDays"]>(async () => { throw new Error("down"); });
    const t = at("2026-11-02T09:00:00+02:00");
    const r = await settleJob.run(context(sql, t, { refillDays }), null);
    expect(r).toMatchObject({ state: { done: false }, next: t + 3600 });
  });
});

describe("month job", () => {
  it("waits for day 2 after 09:00, then is done for the month when nothing is missing", async () => {
    const sql = freshStation();
    const refreshMonth = vi.fn<HistoryOps["refreshMonth"]>(async () => ({ gaps: [] }));
    const early = at("2026-07-02T08:00:00+03:00");
    expect(await monthJob.run(context(sql, early, { refreshMonth }), null)).toEqual({ state: null, next: early + 3600 });
    const t = at("2026-07-02T09:10:00+03:00");
    const r = await monthJob.run(context(sql, t, { refreshMonth }), null);
    expect(refreshMonth).toHaveBeenCalledWith("2026-06");
    expect(r.state).toEqual({ ym: "2026-06", done: true } satisfies MonthState);
    expect(r.next).toBe(t + 86_400);
  });

  it("retries hourly while a gap remains and closes on day 8", async () => {
    const sql = freshStation();
    const refreshMonth = vi.fn<HistoryOps["refreshMonth"]>(async () => ({ gaps: ["2026-06-30"] }));
    const t = at("2026-07-03T10:00:00+03:00");
    expect((await monthJob.run(context(sql, t, { refreshMonth }), null))).toMatchObject({ state: { done: false }, next: t + 3600 });
    const last = at("2026-07-08T10:00:00+03:00");
    expect((await monthJob.run(context(sql, last, { refreshMonth }), { ym: "2026-06", done: false })).state?.done).toBe(true);
  });
});

describe("prune job", () => {
  it("drops samples older than 90 days and inverter history older than 180, then waits for the next midnight", async () => {
    const sql = freshStation();
    const now = at("2026-12-10T03:00:00+02:00");
    const keep = siteHourStart("2026-09-11", 0, ZONE);
    sql.run("INSERT INTO samples (ts) VALUES (?), (?)", keep - 60, keep);
    sql.run("INSERT INTO device_samples (sn, ts, data) VALUES ('A', ?, '[]'), ('A', ?, '[]')", keep - 91 * 86_400, keep);
    const r = await pruneJob.run(context(sql, now), null);
    expect(sql.all("SELECT ts FROM samples")).toEqual([{ ts: keep }]);
    expect(sql.all("SELECT ts FROM device_samples")).toEqual([{ ts: keep }]);
    expect(r.next).toBe(dayBounds("2026-12-10", ZONE)[1] + 600);
  });
});

describe("battery jobs", () => {
  it("stores the battery settings and keeps them when the inverter later refuses", async () => {
    const sql = freshStation();
    let answer: unknown = { success: true, battShutDownCapacity: 15, battLowCapacity: 25 };
    const { deye } = fakeDeye(sql, { "/config/battery": () => answer });
    const ctx = { ...context(sql, 1000), deye, sn: "SN1" };
    expect((await batteryConfigJob.run(ctx, null)).next).toBe(1000 + 86_400);
    expect(readBatteryConfig(sql)).toEqual({ shutdown: 15, low: 25 });
    answer = { success: false, msg: "no permission" };
    await batteryConfigJob.run({ ...ctx, now: 90_000 }, null);
    expect(readBatteryConfig(sql)).toEqual({ shutdown: 15, low: 25 });
  });

  it("rates the pack only when this inverter alone has shown battery current", () => {
    const sql = freshStation(), now = 1_797_000_000;
    const snapshot = { sn: "SN1", collectionTime: now, dataList: [{ key: "BatteryRatedCapacity", value: "400", unit: "AH" }] };
    sql.run("INSERT INTO device (sn, snapshot, snapshot_at, mid_v) VALUES ('SN1', ?, ?, 50)", JSON.stringify(snapshot), now);
    for (let i = 0; i < 60; i++) sql.run("INSERT INTO samples (ts, batt_power, soc) VALUES (?, 2000, 80)", now - i * 300);
    const rated = () => analyseBattery(sql, now, ZONE)?.ratedKwh;
    expect(rated()).toBeNull();
    sql.run("UPDATE device SET channels = '{\"1\":1}'");
    expect(rated()).toBe(20);
    sql.run("INSERT INTO device (sn, channels) VALUES ('SN2', '{\"1\":1}')");
    expect(rated()).toBeNull();
  });

  it("has no analysis without samples", async () => {
    const sql = freshStation();
    await runDueJobs(context(sql, 1_797_000_000), [batteryJob]);
    expect(readBatteryHealth(sql)).toBeNull();
    expect(readJob(sql, "battery")?.next_run).toBe(1_797_000_000 + 86_400);
  });
});
