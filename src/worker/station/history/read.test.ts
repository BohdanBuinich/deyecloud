import { describe, expect, it } from "vitest";
import { station as freshStation } from "../../../../test/support/sql";
import { decodeSamples } from "../../../shared/contract";
import { dayBounds } from "../../../shared/siteTime";
import { readMonth, readPatch, readYear } from "./read";
import { importRows } from "./transfer";

const ZONE = "Europe/Kyiv";
const NOW = Math.floor(Date.parse("2026-12-10T12:00:00+02:00") / 1000);
const [DAY_START] = dayBounds("2026-12-10", ZONE);
const sample = (ts: number, v: number | null = 230) => ({
  ts,
  gen_power: 0,
  use_power: 500,
  grid_power: 500,
  batt_power: -50,
  soc: 80,
  grid_v: v,
});

describe("reads", () => {
  it("reads a day with its points, grid spans and totals", () => {
    const sql = freshStation();
    importRows(sql, "samples", [sample(DAY_START), sample(DAY_START + 60)], ZONE, DAY_START + 90);
    sql.run("UPDATE daily SET use = 12, buy = 10, charge = 2, discharge = 1 WHERE day = '2026-12-10'");
    const day = readPatch(sql, "2026-12-10", ZONE);
    const points = decodeSamples(day.samples);
    expect(points).toHaveLength(2);
    expect(points[0]).toEqual({
      ts: DAY_START,
      use_power: 500,
      grid_power: 500,
      batt_power: -50,
      soc: 80,
      grid_v: 230,
    });
    expect(day.totals).toEqual({ use: 12, buy: 10, charge: 2, discharge: 1 });
    expect(day.grid).toEqual([{ from: DAY_START, to: DAY_START + 90, on: true }]);
  });

  it("sums a year by month with day coverage", () => {
    const sql = freshStation();
    importRows(
      sql,
      "daily",
      [
        { day: "2026-11-01", use: 10, buy: 8, charge: 1, discharge: 1, outage_min: 60, known_min: 1440 },
        { day: "2026-11-02", use: 20, buy: 8, charge: 1, discharge: 1, outage_min: 30, known_min: 1440 },
        { day: "2026-12-01", use: 5, buy: 5, charge: 0, discharge: 0, outage_min: 0, known_min: 1440 },
      ],
      ZONE,
      NOW,
    );
    expect(readMonth(sql, "2026-11-15").map((r) => r.day)).toEqual(["2026-11-01", "2026-11-02"]);
    expect(readYear(sql, "2026-05-01")).toEqual([
      { month: "2026-11", use: 30, buy: 16, charge: 2, discharge: 2, days: 2, outage_min: 90, known_min: 2880 },
      { month: "2026-12", use: 5, buy: 5, charge: 0, discharge: 0, days: 1, outage_min: 0, known_min: 1440 },
    ]);
  });
});
