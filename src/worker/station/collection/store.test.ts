import { describe, expect, it } from "vitest";
import { station as freshStation } from "../../../../test/support/sql";
import type { Fetched } from "./fetch";
import { applyReading, readReading } from "./store";

const ZONE = "Europe/Kyiv";
const NOW = 1_797_000_000; // 2026-12-10 ~ 18:40 Kyiv
const station = (at: number, over: object = {}) => ({
  at,
  genPower: 0,
  usePower: 800,
  gridPower: 800,
  battPower: 0,
  soc: 90,
  ...over,
});
const fetched = (over: Partial<Fetched> = {}): Fetched => ({
  station: station(NOW - 30),
  error: null,
  device: null,
  trendReports: [],
  energy: null,
  ...over,
});

describe("applyReading", () => {
  it("stores a fresh reading as sample, latest reading and day totals", () => {
    const sql = freshStation();
    const totals = { gen: 0, use: 12, buy: 10, sell: 0, charge: 3, discharge: 1 };
    const out = applyReading(sql, fetched({ energy: { day: "2026-12-10", ...totals } }), NOW, ZONE);
    const minute = Math.floor((NOW - 30) / 60) * 60;
    expect(out).toMatchObject({ sampleTs: minute, previousTs: null });
    expect(sql.all("SELECT ts, use_power, grid_power, soc FROM samples")).toEqual([
      { ts: minute, use_power: 800, grid_power: 800, soc: 90 },
    ]);
    expect(readReading(sql)).toMatchObject({ observedAt: NOW - 30, soc: 90, usePower: 800 });
    expect(sql.one("SELECT use, buy FROM daily WHERE day='2026-12-10'")).toEqual({ use: 12, buy: 10 });
    expect(sql.one("SELECT last_poll_ok, frozen_since FROM health")).toEqual({ last_poll_ok: NOW, frozen_since: null });
  });

  it("frozen reading writes health only", () => {
    const sql = freshStation();
    const old = NOW - 3600;
    const out = applyReading(sql, fetched({ station: station(old) }), NOW, ZONE);
    expect(out.sampleTs).toBeNull();
    expect(sql.one("SELECT COUNT(*) AS n FROM samples")).toEqual({ n: 0 });
    expect(sql.one("SELECT frozen_since FROM health")).toEqual({ frozen_since: old });
    applyReading(sql, fetched({ station: station(old) }), NOW + 60, ZONE);
    expect(sql.one("SELECT frozen_since FROM health")).toEqual({ frozen_since: old });
  });

  it("merges a second reading of the same minute without erasing known values", () => {
    const sql = freshStation();
    applyReading(sql, fetched(), NOW, ZONE);
    applyReading(sql, fetched({ station: station(NOW - 20, { soc: undefined, usePower: 700 }) }), NOW + 10, ZONE);
    expect(sql.one("SELECT use_power, soc FROM samples")).toEqual({ use_power: 700, soc: 90 });
  });

  it("reports the newest earlier sample", () => {
    const sql = freshStation();
    applyReading(sql, fetched(), NOW, ZONE);
    const out = applyReading(sql, fetched({ station: station(NOW + 90) }), NOW + 120, ZONE);
    expect(out.previousTs).toBe(Math.floor((NOW - 30) / 60) * 60);
  });

  it("never lets an older reading replace the latest one", () => {
    const sql = freshStation();
    applyReading(sql, fetched(), NOW, ZONE);
    applyReading(sql, fetched({ station: station(NOW - 300, { soc: 10 }) }), NOW + 60, ZONE);
    expect(readReading(sql)?.soc).toBe(90);
  });
});
