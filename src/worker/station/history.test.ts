import { describe, expect, it } from "vitest";
import { dayBounds } from "../../shared/siteTime";
import type { MonthDay } from "../deye/api";
import { exportRows, importDays, importRows, monthDiff, monthGaps, purge, readDay, readMonth, readYear, refreshMonth } from "./history";
import { station as freshStation } from "../../../test/support/sql";
import { fakeDeye } from "../../../test/support/deye";

const ZONE = "Europe/Kyiv";
const NOW = Math.floor(Date.parse("2026-12-10T12:00:00+02:00") / 1000);
const [DAY_START] = dayBounds("2026-12-10", ZONE);
const sample = (ts: number, v: number | null = 230) => ({ ts, gen_power: 0, use_power: 500, grid_power: 500, batt_power: -50, soc: 80, grid_v: v });

describe("export and import", () => {
  it("round-trips every table", () => {
    const a = freshStation();
    importRows(a, "samples", [sample(DAY_START), sample(DAY_START + 60, 0)], ZONE, NOW);
    importRows(a, "daily", [{ day: "2026-01-05", gen: 0, use: 30, buy: 20, sell: 0, charge: 5, discharge: 4, outage_min: 120, known_min: 1440 }], ZONE, NOW);
    importRows(a, "device_samples", [{ sn: "SN1", ts: DAY_START, data: "[]" }], ZONE, NOW);
    importRows(a, "settings", [{ cap_kwh: 15, low_soc: 25, cutoff_soc: 12, rate: 4.3 }], ZONE, NOW);
    importRows(a, "channels", [{ sn: "SN1", channels: { 1: DAY_START } }], ZONE, NOW);
    const b = freshStation();
    for (const table of ["daily", "samples", "device_samples", "settings", "channels"] as const) importRows(b, table, [...exportRows(a, table)], ZONE, NOW);
    for (const table of ["samples", "daily", "device_samples", "settings", "channels"] as const) {
      expect([...exportRows(b, table)]).toEqual([...exportRows(a, table)]);
    }
    expect([...exportRows(b, "settings")]).toEqual([{ cap_kwh: 15, low_soc: 25, cutoff_soc: 12, rate: 4.3 }]);
    expect([...exportRows(b, "daily")].find((d) => d.day === "2026-01-05")).toMatchObject({ outage_min: 120, known_min: 1440 });
  });

  it("keeps samples already stored", () => {
    const sql = freshStation();
    importRows(sql, "samples", [sample(DAY_START)], ZONE, NOW);
    const out = importRows(sql, "samples", [{ ...sample(DAY_START), use_power: 1 }, sample(DAY_START + 60)], ZONE, NOW);
    expect(out).toEqual({ inserted: 1, earliest: DAY_START + 60 });
    expect(sql.one("SELECT use_power FROM samples WHERE ts = ?", DAY_START)).toEqual({ use_power: 500 });
  });

  it("fills fields a stored sample lacks and rebuilds grid state from it", () => {
    const sql = freshStation();
    // Deye's history frames carry no grid voltage; the old database had it.
    importRows(sql, "samples", [{ ...sample(DAY_START), grid_v: null, grid_power: 0, batt_power: 0 }], ZONE, NOW);
    const out = importRows(sql, "samples", [sample(DAY_START), sample(DAY_START + 60)], ZONE, NOW);
    expect(out).toEqual({ inserted: 2, earliest: DAY_START });
    expect(sql.one("SELECT grid_v, grid_power FROM samples WHERE ts = ?", DAY_START)).toEqual({ grid_v: 230, grid_power: 0 });
    expect(importRows(sql, "samples", [sample(DAY_START)], ZONE, NOW)).toEqual({ inserted: 0, earliest: null });
  });

  it("rebuilds grid state from imported samples", () => {
    const sql = freshStation();
    importRows(sql, "samples", [sample(DAY_START), sample(DAY_START + 60, 0), sample(DAY_START + 120)], ZONE, DAY_START + 150);
    expect(readDay(sql, "2026-12-10", ZONE).grid).toEqual([
      { from: DAY_START, to: DAY_START + 60, on: true }, { from: DAY_START + 60, to: DAY_START + 120, on: false },
      { from: DAY_START + 120, to: DAY_START + 150, on: true }]);
  });

  it("refuses unknown tables and malformed rows", () => {
    const sql = freshStation();
    expect(() => importRows(sql, "meta" as never, [], ZONE, NOW)).toThrow(/table/);
    expect(() => importRows(sql, "samples", [{ ts: "x" }], ZONE, NOW)).toThrow(/ts/);
  });
});

describe("reads", () => {
  it("reads a day with its points, grid spans and totals", () => {
    const sql = freshStation();
    importRows(sql, "samples", [sample(DAY_START), sample(DAY_START + 60)], ZONE, DAY_START + 90);
    sql.run("UPDATE daily SET use = 12, buy = 10, charge = 2, discharge = 1 WHERE day = '2026-12-10'");
    const day = readDay(sql, "2026-12-10", ZONE);
    expect(day.points).toHaveLength(2);
    expect(day.points[0]).toEqual({ ts: DAY_START, use_power: 500, grid_power: 500, batt_power: -50, soc: 80, grid_v: 230 });
    expect(day.totals).toEqual({ use: 12, buy: 10, charge: 2, discharge: 1 });
    expect(day.grid).toEqual([{ from: DAY_START, to: DAY_START + 90, on: true }]);
  });

  it("sums a year by month with day coverage", () => {
    const sql = freshStation();
    importRows(sql, "daily", [
      { day: "2026-11-01", use: 10, buy: 8, charge: 1, discharge: 1, outage_min: 60, known_min: 1440 },
      { day: "2026-11-02", use: 20, buy: 8, charge: 1, discharge: 1, outage_min: 30, known_min: 1440 },
      { day: "2026-12-01", use: 5, buy: 5, charge: 0, discharge: 0, outage_min: 0, known_min: 1440 },
    ], ZONE, NOW);
    expect(readMonth(sql, "2026-11-15").map((r) => r.day)).toEqual(["2026-11-01", "2026-11-02"]);
    expect(readYear(sql, "2026-05-01")).toEqual([
      { month: "2026-11", use: 30, buy: 16, charge: 2, discharge: 2, days: 2, outage_min: 90, known_min: 2880 },
      { month: "2026-12", use: 5, buy: 5, charge: 0, discharge: 0, days: 1, outage_min: 0, known_min: 1440 },
    ]);
  });
});

describe("purge", () => {
  it("counts in a dry run and deletes with grid state rebuilt when confirmed", () => {
    const sql = freshStation();
    importRows(sql, "samples", [sample(DAY_START), sample(DAY_START + 60, 0), sample(DAY_START + 120)], ZONE, DAY_START + 150);
    expect(purge(sql, DAY_START + 30, DAY_START + 90, false, ZONE, DAY_START + 150)).toMatchObject({ dryRun: true, samples: 1 });
    expect(sql.one("SELECT COUNT(*) AS n FROM samples")).toEqual({ n: 3 });
    purge(sql, DAY_START + 30, DAY_START + 90, true, ZONE, DAY_START + 150);
    expect(readDay(sql, "2026-12-10", ZONE).grid).toEqual([{ from: DAY_START, to: DAY_START + 150, on: true }]);
  });
});

describe("importDays", () => {
  const frames = (day: string) => ({ success: true, stationDataItems: [0, 300, 600].map((s) => ({
    timeStamp: dayBounds(day, ZONE)[0] + s + 7, consumptionPower: 400, wirePower: 400, batteryPower: 0, batterySOC: 90 })) });
  const totals = (day: string) => ({ success: true, stationDataItems: [{ year: 2026, month: 12, day: Number(day.slice(8)),
    generationValue: 0, consumptionValue: 9, purchaseValue: 9, gridValue: 0, chargeValue: 1, dischargeValue: 1 }] });

  it("stores frames at their minute and day totals, then rebuilds the grid", async () => {
    const sql = freshStation();
    const { deye } = fakeDeye(sql, { "/station/history": (b: { granularity: number; startAt: string }) =>
      b.granularity === 1 ? frames(b.startAt) : totals(b.startAt) });
    const r = await importDays(sql, deye, "2026-12-08", "2026-12-09", ZONE, NOW);
    expect(r).toMatchObject({ days: ["2026-12-08", "2026-12-09"], totalsDays: ["2026-12-08", "2026-12-09"], samplesWritten: 6, failed: 0 });
    expect(sql.one("SELECT MIN(ts) % 60 AS r FROM samples")).toEqual({ r: 0 });
    expect(sql.one("SELECT use FROM daily WHERE day = '2026-12-09'")).toEqual({ use: 9 });
    expect(readDay(sql, "2026-12-09", ZONE).grid.length).toBeGreaterThan(0);
  });

  it("stops at the first auth hold", async () => {
    const sql = freshStation();
    const { deye } = fakeDeye(sql, {}, () => NOW);
    sql.run("UPDATE deye_auth SET token = NULL, fails = 1, fail_at = ?", NOW);
    const r = await importDays(sql, deye, "2026-12-01", "2026-12-05", ZONE, NOW);
    expect(r).toMatchObject({ failed: 1, samplesWritten: 0 });
    expect(r.stopped).toMatch(/on hold/);
  });
});

const row = (day: string, gen: number, use = 40, buy = 10, sell = 0, charge = 12, discharge = 11): MonthDay => ({ day, gen, use, buy, sell, charge, discharge });

describe("monthDiff", () => {
  it("rewrites an all-zero month-end row and small drifts", () => {
    const deye = [row("2026-06-29", 49.4, 73.1, 23.8), row("2026-06-30", 30.4, 45.5, 16.4, 0.1, 13.8, 12.6)];
    const stored = [row("2026-06-29", 49.4, 72.7, 23.4), row("2026-06-30", 0, 0, 0, 0, 0, 0)];
    expect(monthDiff(deye, stored, "2026-12-16").map((r) => r.day)).toEqual(["2026-06-29", "2026-06-30"]);
  });
  it("adds a missing day and leaves equal days alone", () => {
    expect(monthDiff([row("2026-07-01", 40), row("2026-07-02", 41.2)], [row("2026-07-02", 41.2000001)], "2026-12-16").map((r) => r.day)).toEqual(["2026-07-01"]);
  });
  it("never writes an all-zero placeholder and skips today", () => {
    expect(monthDiff([row("2026-06-02", 0, 0, 0, 0, 0, 0)], [row("2026-06-02", 1.1)], "2026-12-16")).toEqual([]);
    expect(monthDiff([row("2026-12-16", 5), row("2026-12-15", 29.3)], [], "2026-12-16").map((r) => r.day)).toEqual(["2026-12-15"]);
  });
});

describe("monthGaps", () => {
  const zero = row("2026-06-30", 0, 0, 0, 0, 0, 0);
  const june = (n: number) => Array.from({ length: n }, (_, i) => row(`2026-06-${String(i + 1).padStart(2, "0")}`, 40));
  it("counts a day without Deye's real figures as a gap", () => {
    expect(monthGaps(june(29), [...june(29), zero], "2026-12-16", "2026-06")).toEqual(["2026-06-30"]);
    expect(monthGaps(june(30), [zero], "2026-12-16", "2026-06")).toEqual([]);
    expect(monthGaps(june(29), [row("2026-06-30", 30.1)], "2026-12-16", "2026-06")).toEqual(["2026-06-30"]);
  });
  it("starts at the first known day and stops before today", () => {
    expect(monthGaps(june(30).slice(2), june(30).slice(2), "2026-12-16", "2026-06")).toEqual([]);
    expect(monthGaps([row("2026-12-01", 40)], [], "2026-12-03", "2026-12")).toEqual(["2026-12-02"]);
    expect(monthGaps([], [row("2026-06-29", 49)], "2026-12-16", "2026-06")).toEqual(["2026-06-29", "2026-06-30"]);
  });
});

describe("refreshMonth", () => {
  it("writes the differing days only when asked to", async () => {
    const sql = freshStation();
    const items = [1, 2].map((d) => ({ year: 2026, month: 11, day: d, generationValue: 0, consumptionValue: 10 + d, purchaseValue: 5,
      gridValue: 0, chargeValue: 1, dischargeValue: 1 }));
    const { deye } = fakeDeye(sql, { "/station/history": { success: true, stationDataItems: items } });
    importRows(sql, "daily", [{ day: "2026-11-01", gen: 0, use: 11, buy: 5, sell: 0, charge: 1, discharge: 1, outage_min: 5, known_min: 1440 }], ZONE, NOW);
    const dry = await refreshMonth(sql, deye, "2026-11", false, "2026-12-10");
    expect(dry.changes.map((c) => c.day)).toEqual(["2026-11-02"]);
    expect(sql.one("SELECT COUNT(*) AS n FROM daily WHERE day LIKE '2026-11%'")).toEqual({ n: 1 });
    await refreshMonth(sql, deye, "2026-11", true, "2026-12-10");
    expect(sql.one("SELECT use, outage_min FROM daily WHERE day = '2026-11-02'")).toEqual({ use: 12, outage_min: null });
    expect(sql.one("SELECT outage_min FROM daily WHERE day = '2026-11-01'")).toEqual({ outage_min: 5 });
  });
});
