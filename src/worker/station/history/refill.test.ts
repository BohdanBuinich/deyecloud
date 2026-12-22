import { describe, expect, it } from "vitest";
import { fakeDeye } from "../../../../test/support/deye";
import { station as freshStation } from "../../../../test/support/sql";
import { dayBounds } from "../../../shared/siteTime";
import { dayGrid } from "../grid/spans";
import { refillDays } from "./refill";

const ZONE = "Europe/Kyiv";
const NOW = Math.floor(Date.parse("2026-12-10T12:00:00+02:00") / 1000);

describe("refillDays", () => {
  const frames = (day: string) => ({ success: true, stationDataItems: [0, 300, 600].map((s) => ({
    timeStamp: dayBounds(day, ZONE)[0] + s + 7, consumptionPower: 400, wirePower: 400, batteryPower: 0, batterySOC: 90 })) });
  const totals = (day: string) => ({ success: true, stationDataItems: [{ year: 2026, month: 12, day: Number(day.slice(8)),
    generationValue: 0, consumptionValue: 9, purchaseValue: 9, gridValue: 0, chargeValue: 1, dischargeValue: 1 }] });

  it("stores frames at their minute and day totals, then rebuilds the grid", async () => {
    const sql = freshStation();
    const { deye } = fakeDeye(sql, { "/station/history": (b: { granularity: number; startAt: string }) =>
      b.granularity === 1 ? frames(b.startAt) : totals(b.startAt) });
    const r = await refillDays(sql, deye, "2026-12-08", "2026-12-09", ZONE, NOW);
    expect(r).toMatchObject({ days: ["2026-12-08", "2026-12-09"], totalsDays: ["2026-12-08", "2026-12-09"], samplesWritten: 6, failed: 0 });
    expect(sql.one("SELECT MIN(ts) % 60 AS r FROM samples")).toEqual({ r: 0 });
    expect(sql.one("SELECT use FROM daily WHERE day = '2026-12-09'")).toEqual({ use: 9 });
    expect(dayGrid(sql, "2026-12-09", ZONE).length).toBeGreaterThan(0);
  });

  it("stops at the first auth hold", async () => {
    const sql = freshStation();
    const { deye } = fakeDeye(sql, {}, () => NOW);
    sql.run("UPDATE deye_auth SET token = NULL, fails = 1, fail_at = ?", NOW);
    const r = await refillDays(sql, deye, "2026-12-01", "2026-12-05", ZONE, NOW);
    expect(r).toMatchObject({ failed: 1, samplesWritten: 0 });
    expect(r.stopped).toMatch(/on hold/);
  });
});
