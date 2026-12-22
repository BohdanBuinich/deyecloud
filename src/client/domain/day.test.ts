import { describe, expect, it } from "vitest";
import type { Sample } from "../../shared/power";
import { dayModel, energyBySource } from "./day";

const T0 = 1_766_095_200; // a midnight-aligned base
const S = (min: number, o: Partial<Sample> = {}): Sample => ({ ts: T0 + min * 60, use_power: 1000, grid_power: 1000, batt_power: 0, soc: 100, grid_v: 230, ...o });
const off = (min: number, soc: number): Sample => S(min, { grid_power: 0, batt_power: 1000, grid_v: 0, soc });

describe("energy by source", () => {
  it("splits consumption between grid and battery", () => {
    const e = energyBySource([S(0), off(30, 90)], T0, T0 + 3600);
    expect(e.grid).toBeCloseTo(0.1667, 3); // 1 kW for 10 min (one sample spans at most 10 min)
    expect(e.batt).toBeCloseTo(0.0833, 3); // the last sample stands for half a span
  });
  it("never counts battery charging as consumption from the battery", () => {
    const e = energyBySource([S(0, { batt_power: -2000, grid_power: 3000 }), S(5)], T0, T0 + 300);
    expect(e.batt).toBe(0);
    expect(e.grid).toBeCloseTo(1000 * 300 / 3.6e6, 6);
  });
});

describe("dayModel", () => {
  const slots = { starts: Array.from({ length: 24 }, (_, h) => T0 + h * 3600), hours: [], end: T0 + 86400 };
  const points = [...Array.from({ length: 12 }, (_, i) => S(i * 5)), ...Array.from({ length: 6 }, (_, i) => off(60 + i * 5, 100 - i * 2))];
  // The server's spans, as of its last collection two minutes ago.
  const grid = [{ from: T0, to: T0 + 3600, on: true }, { from: T0 + 3600, to: T0 + 88 * 60, on: false }];
  const m = dayModel({ points, grid }, slots, T0 + 90 * 60);
  it("splits each hour by where the power came from", () => {
    expect(m.hours[0]).toMatchObject({ known: true, batt: 0 });
    expect(m.hours[1]).toMatchObject({ known: true, grid: 0 });
    expect(m.hours[2]).toMatchObject({ future: true, known: false });
    expect([m.outageMinutes, m.knownMinutes]).toEqual([30, 90]);
  });
  it("lists the ongoing outage with its charge change", () => {
    expect(m.outages).toHaveLength(1);
    expect(m.outages[0]).toMatchObject({ from: T0 + 3600, ongoing: true, socFrom: 100 });
    expect(m.outages[0].socTo).toBe(90);
    expect(m.outages[0].to).toBe(T0 + 90 * 60);
  });
  it("marks time between known spans as unknown", () => {
    const g = [{ from: T0, to: T0 + 600, on: true }, { from: T0 + 1800, to: T0 + 2400, on: true }];
    expect(dayModel({ points: [S(0), S(30)], grid: g }, slots, T0 + 70 * 60).spans).toEqual([
      { from: T0, to: T0 + 600, on: true }, { from: T0 + 600, to: T0 + 1800, on: null }, { from: T0 + 1800, to: T0 + 2400, on: true }]);
  });
});
