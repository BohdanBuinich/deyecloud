import { describe, expect, it } from "vitest";
import { dayBounds } from "../../../shared/siteTime";
import type { StationEnv } from "../config";
import { importRows } from "../history";
import { dayMessage, snapshotMessage, tickMessage } from "../live";
import { BUILD } from "../../../shared/build";
import { freshStation } from "./helpers";

const ZONE = "Europe/Kyiv";
const NOW = Math.floor(Date.parse("2026-12-10T12:00:00+02:00") / 1000);
const ENV = { DEYE_STATION_ID: "1" } as StationEnv;
const sample = (ts: number) => ({ ts, use_power: 500, grid_power: 500, batt_power: -50, soc: 80, grid_v: 230 });

describe("live messages", () => {
  it("snapshot carries status and the whole of today", () => {
    const sql = freshStation();
    const [start] = dayBounds("2026-12-10", ZONE);
    importRows(sql, "samples", [sample(start), sample(start + 60)], ZONE, NOW);
    const m = snapshotMessage(sql, ENV, ZONE, NOW);
    expect(m.type).toBe("snapshot");
    expect(m.build).toBe(BUILD);
    expect(m.day.points).toHaveLength(2);
    expect(dayMessage(sql, ENV, ZONE, NOW).type).toBe("day");
  });

  it("tick carries only the samples from the given minute and today's grid", () => {
    const sql = freshStation();
    const [start] = dayBounds("2026-12-10", ZONE);
    importRows(sql, "samples", [sample(start), sample(start + 60), sample(start + 120)], ZONE, start + 150);
    const m = tickMessage(sql, ENV, ZONE, start + 150, start + 120);
    expect(m).toMatchObject({ type: "tick", date: "2026-12-10", points: [{ ts: start + 120 }], grid: [{ from: start, to: start + 150, on: true }], totals: { use: null, buy: null, charge: null, discharge: null } });
  });

  it("tick of a new day starts that day", () => {
    const sql = freshStation();
    const [, end] = dayBounds("2026-12-10", ZONE);
    importRows(sql, "samples", [sample(end - 60), sample(end)], ZONE, end + 30);
    expect(tickMessage(sql, ENV, ZONE, end + 30, end)).toMatchObject({ date: "2026-12-11", points: [{ ts: end }] });
  });
});
