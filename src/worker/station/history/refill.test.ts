import { describe, expect, it } from "vitest";
import { fakeDeye } from "../../../../test/support/deye";
import { station as freshStation } from "../../../../test/support/sql";
import { dayGrid } from "../grid/spans";
import { refillDays } from "./refill";
import { KYIV } from "../../../shared/siteTime";
import { at } from "../../../../test/support/readings";

const NOW = at("2026-12-10T12:00:00+02:00");

describe("refillDays", () => {
  /** A station that knows its inverter. */
  const withInverter = () => {
    const sql = freshStation();
    sql.run(
      "INSERT INTO device (sn, snapshot, snapshot_at) VALUES ('SN1', ?, ?)",
      JSON.stringify({ sn: "SN1", collectionTime: NOW - 60, dataList: [] }),
      NOW - 60,
    );
    return sql;
  };
  /** Mains off, battery idle: only the voltage tells. */
  const POINTS: Record<string, number> = {
    TotalSolarPower: 0,
    TotalConsumptionPower: 10,
    TotalGridPower: 0,
    BatteryPower: 10,
    SOC: 90,
    GridVoltageL1: 0,
    GridVoltageL2: 0,
    GridVoltageL3: 0,
  };
  const past = (b: { startTimestamp: number; measurePoints: string[] }) => ({
    success: true,
    dataList: [7, 187, 367].map((s) => ({
      time: String(b.startTimestamp + s),
      itemList: b.measurePoints.map((key) => ({ key, value: String(POINTS[key]), unit: "" })),
    })),
  });
  const totals = (day: string) => ({
    success: true,
    stationDataItems: [
      {
        year: 2026,
        month: 12,
        day: Number(day.slice(8)),
        generationValue: 0,
        consumptionValue: 9,
        purchaseValue: 9,
        gridValue: 0,
        chargeValue: 1,
        dischargeValue: 1,
      },
    ],
  });

  it("stores past readings at their minute and day totals, then rebuilds the grid", async () => {
    const sql = withInverter();
    const { deye } = fakeDeye(sql, {
      "/device/historyRaw": past,
      "/station/history": (b: { startAt: string }) => totals(b.startAt),
    });
    const r = await refillDays(sql, deye, "2026-12-08", "2026-12-09", KYIV, NOW);
    expect(r).toMatchObject({
      days: ["2026-12-08", "2026-12-09"],
      totalsDays: ["2026-12-08", "2026-12-09"],
      samplesWritten: 6,
      failed: 0,
    });
    expect(sql.one("SELECT MIN(ts) % 60 AS r FROM samples")).toEqual({ r: 0 });
    expect(sql.one("SELECT use FROM daily WHERE day = '2026-12-09'")).toEqual({ use: 9 });
    expect(sql.one("SELECT use_power, soc, grid_v FROM samples")).toEqual({ use_power: 10, soc: 90, grid_v: 0 });
    expect(dayGrid(sql, "2026-12-09", KYIV)[0]).toMatchObject({ on: false });
  });

  it("keeps the totals when the inverter's readings cannot be had, and says so", async () => {
    const sql = withInverter();
    const { deye } = fakeDeye(sql, { "/station/history": (b: { startAt: string }) => totals(b.startAt) });
    expect(await refillDays(sql, deye, "2026-12-09", "2026-12-09", KYIV, NOW)).toMatchObject({
      days: ["2026-12-09"],
      totalsDays: ["2026-12-09"],
      samplesWritten: 0,
      failed: 1,
    });
  });

  it("reports missing totals even when the historical samples were saved", async () => {
    const sql = withInverter();
    const { deye } = fakeDeye(sql, { "/device/historyRaw": past });
    const result = await refillDays(sql, deye, "2026-12-09", "2026-12-09", KYIV, NOW);
    expect(result).toMatchObject({
      samplesWritten: 3,
      failed: 1,
      totalsDays: [],
      detail: [{ error: expect.stringContaining("/station/history") }],
    });
    expect(dayGrid(sql, "2026-12-09", KYIV)).not.toHaveLength(0);
  });

  it("keeps successful totals if the history endpoint is on hold", async () => {
    const sql = withInverter();
    sql.run(
      "INSERT INTO deye_pauses(path, fails, until, reason) VALUES ('/device/historyRaw',1,?,'paused')",
      NOW + 300,
    );
    const { deye } = fakeDeye(sql, { "/station/history": totals("2026-12-08") }, () => NOW);
    const result = await refillDays(sql, deye, "2026-12-08", "2026-12-09", KYIV, NOW);
    expect(result.stopped).toContain("paused");
    expect(result.totalsDays).toEqual(["2026-12-08"]);
    expect(sql.one("SELECT use FROM daily")).toEqual({ use: 9 });
  });

  it("rejects future samples returned beyond today's requested end", async () => {
    const sql = withInverter();
    const { deye } = fakeDeye(sql, {
      "/device/historyRaw": () => ({
        success: true,
        dataList: [{ time: NOW + 600, itemList: [{ key: "SOC", value: 88 }] }],
      }),
      "/station/history": totals("2026-12-10"),
    });
    const result = await refillDays(sql, deye, "2026-12-10", "2026-12-10", KYIV, NOW);
    expect(result.samplesWritten).toBe(0);
    expect(sql.one("SELECT * FROM samples")).toBeNull();
  });

  it("rolls back all days when rebuilding the grid fails", async () => {
    const sql = withInverter();
    sql.exec("CREATE TRIGGER reject_span BEFORE INSERT ON grid_spans BEGIN SELECT RAISE(ABORT, 'span failed'); END");
    const { deye } = fakeDeye(sql, {
      "/device/historyRaw": past,
      "/station/history": (b: { startAt: string }) => totals(b.startAt),
    });
    await expect(refillDays(sql, deye, "2026-12-08", "2026-12-09", KYIV, NOW)).rejects.toThrow("span failed");
    expect(sql.one("SELECT * FROM samples")).toBeNull();
    expect(sql.one("SELECT * FROM daily")).toBeNull();
  });

  it("stops at the first auth hold", async () => {
    const sql = freshStation();
    const { deye } = fakeDeye(sql, {}, () => NOW);
    sql.run("UPDATE deye_auth SET token = NULL, fails = 1, fail_at = ?", NOW);
    const r = await refillDays(sql, deye, "2026-12-01", "2026-12-05", KYIV, NOW);
    expect(r).toMatchObject({ failed: 1, samplesWritten: 0 });
    expect(r.stopped).toMatch(/on hold/);
  });
});
