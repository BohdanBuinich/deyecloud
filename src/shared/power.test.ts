import { describe, expect, it } from "vitest";
import { batteryFlow, FLOW_W, gridMinutes, gridOn, socAt, spans, type Sample } from "./power";

const T0 = 1_766_095_200; // a midnight-aligned base
const S = (min: number, o: Partial<Sample> = {}): Sample => ({
  ts: T0 + min * 60,
  use_power: 1000,
  grid_power: 1000,
  batt_power: 0,
  soc: 100,
  grid_v: 230,
  ...o,
});
const off = (min: number, soc: number): Sample => S(min, { grid_power: 0, batt_power: 1000, grid_v: 0, soc });

describe("gridOn", () => {
  it("trusts the grid voltage when present", () => {
    expect(gridOn({ grid_v: 231, grid_power: 0, batt_power: 900 })).toBe(true);
    expect(gridOn({ grid_v: 0, grid_power: 800, batt_power: 0 })).toBe(false);
  });
  it("falls back to the power flows on old samples", () => {
    expect(gridOn({ grid_v: null, grid_power: 900, batt_power: 0 })).toBe(true);
    expect(gridOn({ grid_v: null, grid_power: 0, batt_power: 900 })).toBe(false);
    expect(gridOn({ grid_v: null, grid_power: 0, batt_power: -800 })).toBe(true);
    expect(gridOn({ grid_v: null, grid_power: 5, batt_power: 5 })).toBeNull();
  });
});

describe("spans and outage minutes", () => {
  const samples = [S(0), S(5), off(10, 98), off(15, 96), off(20, 94), S(25, { soc: 94 }), S(30, { soc: 95 })];
  it("merges samples into stretches", () => {
    const sp = spans(samples, T0 + 35 * 60);
    expect(sp.map((s) => [(s.from - T0) / 60, (s.to - T0) / 60, s.on])).toEqual([
      [0, 10, true],
      [10, 25, false],
      [25, 35, true],
    ]);
  });
  it("counts minutes off mains and minutes covered", () => {
    expect(gridMinutes(spans(samples, T0 + 35 * 60), T0, T0 + 3600)).toEqual({ out: 15, known: 35 });
  });
  it("turns a long gap into unknown time, not an outage", () => {
    const sp = spans([S(0), S(60)], T0 + 65 * 60);
    expect(sp.find((s) => s.on == null)).toEqual({ from: T0 + 600, to: T0 + 3600, on: null });
    expect(gridMinutes(sp, T0, T0 + 3600).out).toBe(0);
  });
});

describe("socAt", () => {
  it("interpolates between samples and refuses to guess across a gap", () => {
    const s = [S(0, { soc: 100 }), S(10, { soc: 80 })];
    expect(socAt(s, T0 + 300)).toBe(90);
    expect(socAt([S(0), S(120)], T0 + 3600)).toBeNull();
  });
});

it("calls battery power within the noise idle", () => {
  expect([FLOW_W + 1, FLOW_W, 0, -FLOW_W, -FLOW_W - 1].map(batteryFlow)).toEqual([
    "discharging",
    "idle",
    "idle",
    "idle",
    "charging",
  ]);
});
