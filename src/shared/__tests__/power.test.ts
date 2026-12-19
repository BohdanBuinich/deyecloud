import { describe, expect, it } from "vitest";
import { dayModel, energy, forecast, gridOn, outageMinutes, socAt, spans, type Sample } from "../power";

const T0 = 1_766_095_200; // a midnight-aligned base
const S = (min: number, o: Partial<Sample> = {}): Sample => ({ ts: T0 + min * 60, use_power: 1000, grid_power: 1000, batt_power: 0, soc: 100, grid_v: 230, ...o });
const off = (min: number, soc: number): Sample => S(min, { grid_power: 0, batt_power: 1000, grid_v: 0, soc });

describe("gridOn", () => {
  it("trusts the grid voltage when present", () => {
    expect(gridOn({ grid_v: 231, grid_power: 0, batt_power: 900 })).toBe(true);
    expect(gridOn({ grid_v: 0, grid_power: 800, batt_power: 0 })).toBe(false);
  });
  it("falls back to the power flows on old samples", () => {
    expect(gridOn({ grid_power: 900, batt_power: 0 })).toBe(true);
    expect(gridOn({ grid_power: 0, batt_power: 900 })).toBe(false);
    expect(gridOn({ grid_power: 0, batt_power: -800 })).toBe(true);
    expect(gridOn({ grid_power: 5, batt_power: 5 })).toBeNull();
  });
});

describe("spans and outage minutes", () => {
  const samples = [S(0), S(5), off(10, 98), off(15, 96), off(20, 94), S(25, { soc: 94 }), S(30, { soc: 95 })];
  it("merges samples into stretches", () => {
    const sp = spans(samples, T0 + 35 * 60);
    expect(sp.map((s) => [(s.from - T0) / 60, (s.to - T0) / 60, s.on])).toEqual([[0, 10, true], [10, 25, false], [25, 35, true]]);
  });
  it("counts minutes off mains and minutes covered", () => {
    expect(outageMinutes(spans(samples, T0 + 35 * 60), T0, T0 + 3600)).toEqual({ out: 15, known: 35 });
  });
  it("turns a long gap into unknown time, not an outage", () => {
    const sp = spans([S(0), S(60)], T0 + 65 * 60);
    expect(sp.find((s) => s.on == null)).toEqual({ from: T0 + 600, to: T0 + 3600, on: null });
    expect(outageMinutes(sp, T0, T0 + 3600).out).toBe(0);
  });
});

describe("energy by source", () => {
  it("splits consumption between grid and battery", () => {
    const e = energy([S(0), off(30, 90)], T0, T0 + 3600);
    expect(e.grid).toBeCloseTo(0.1667, 3); // 1 kW for 10 min (one sample spans at most 10 min)
    expect(e.batt).toBeCloseTo(0.0833, 3); // the last sample stands for half a span
  });
  it("never counts battery charging as consumption from the battery", () => {
    const e = energy([S(0, { batt_power: -2000, grid_power: 3000 }), S(5)], T0, T0 + 300);
    expect(e.batt).toBe(0);
    expect(e.grid).toBeCloseTo(1000 * 300 / 3.6e6, 6);
  });
});

describe("socAt", () => {
  it("interpolates between samples and refuses to guess across a gap", () => {
    const s = [S(0, { soc: 100 }), S(10, { soc: 80 })];
    expect(socAt(s, T0 + 300)).toBe(90);
    expect(socAt([S(0), S(120)], T0 + 3600)).toBeNull();
  });
});

describe("dayModel", () => {
  const hourStarts = Array.from({ length: 24 }, (_, h) => T0 + h * 3600);
  const samples = [...Array.from({ length: 12 }, (_, i) => S(i * 5)), ...Array.from({ length: 6 }, (_, i) => off(60 + i * 5, 100 - i * 2))];
  // The server's spans, as of its last collection two minutes ago.
  const grid = [{ from: T0, to: T0 + 3600, on: true }, { from: T0 + 3600, to: T0 + 88 * 60, on: false }];
  const m = dayModel(samples, grid, hourStarts, T0 + 86400, T0 + 90 * 60);
  it("labels hours by where the power came from", () => {
    expect(m.hours[0].state).toBe("ok");
    expect(m.hours[1].state).toBe("batt");
    expect(m.hours[2].future).toBe(true);
  });
  it("lists the ongoing outage with its charge change", () => {
    expect(m.outages).toHaveLength(1);
    expect(m.outages[0]).toMatchObject({ from: T0 + 3600, ongoing: true, socA: 100 });
    expect(m.outages[0].socB).toBe(90);
    expect(m.outages[0].to).toBe(T0 + 90 * 60);
  });
  it("marks time between known spans as unknown", () => {
    const g = [{ from: T0, to: T0 + 600, on: true }, { from: T0 + 1800, to: T0 + 2400, on: true }];
    expect(dayModel([S(0), S(30)], g, hourStarts, T0 + 86400, T0 + 70 * 60).spans).toEqual([
      { from: T0, to: T0 + 600, on: true }, { from: T0 + 600, to: T0 + 1800, on: null }, { from: T0 + 1800, to: T0 + 2400, on: true }]);
  });
});

describe("forecast", () => {
  const base = { soc: 60, capKwh: 10, floorSoc: 10, now: T0 };
  it("says how long the battery lasts off mains", () => {
    const f = forecast({ ...base, battW: 2500, loadW: 2500, gridOn: false });
    expect(f.empty?.hours).toBeCloseTo(2, 5);
    expect(f.full).toBeUndefined();
  });
  it("says when the battery is full and the reserve on mains", () => {
    const f = forecast({ ...base, battW: -2000, loadW: 1000, gridOn: true });
    expect(f.full?.hours).toBeCloseTo(2, 5);
    expect(f.reserve?.hours).toBeCloseTo(5, 5);
  });
  it("gives no answer without a capacity", () => {
    expect(forecast({ ...base, capKwh: null, battW: 2500, loadW: 2500, gridOn: false })).toEqual({});
  });
});
