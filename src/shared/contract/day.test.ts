import * as v from "valibot";
import { describe, expect, it } from "vitest";
import type { Sample } from "../power";
import { applyPatch, dayPatch, DayPatch, decodeSamples, encodeSamples, type Day } from "./day";

const T = 1_797_789_000;
const sample = (ts: number, over: Partial<Sample> = {}): Sample => ({
  ts,
  use_power: 1234,
  grid_power: 0,
  batt_power: 1200,
  soc: 87,
  grid_v: 0,
  ...over,
});
const day = (points: Sample[]): Day => ({
  date: "2026-12-20",
  points,
  grid: [{ from: T, to: T + 600, on: false }],
  totals: null,
});

describe("sample columns", () => {
  it("round-trips samples, rounding power to watts and charge and volts to tenths", () => {
    const samples = [
      sample(T, { use_power: 1234.4, soc: 87.25, grid_v: 229.96 }),
      sample(T + 180, { batt_power: null, soc: null, grid_v: undefined }),
    ];
    expect(decodeSamples(encodeSamples(samples))).toEqual([
      { ts: T, use_power: 1234, grid_power: 0, batt_power: 1200, soc: 87.3, grid_v: 230 },
      { ts: T + 180, use_power: 1234, grid_power: 0, batt_power: null, soc: null, grid_v: null },
    ]);
  });

  it("encodes no samples", () => {
    expect(decodeSamples(encodeSamples([]))).toEqual([]);
  });

  it("is under a third of the size of the same samples as objects", () => {
    const samples = Array.from({ length: 480 }, (_, i) =>
      sample(T + i * 180, { use_power: 1000 + i, soc: 90 - i / 10, grid_v: 231.4 }),
    );
    expect(JSON.stringify(encodeSamples(samples)).length).toBeLessThan(JSON.stringify(samples).length / 3);
  });

  it("rejects columns of different lengths", () => {
    const patch = dayPatch(day([sample(T)]), null);
    patch.samples.soc.push(1);
    expect(v.is(DayPatch, patch)).toBe(false);
  });
});

describe("applyPatch", () => {
  const held = day([sample(T), sample(T + 180), sample(T + 360)]);

  it("replaces the day with a whole-day patch", () => {
    const fresh = day([sample(T + 60)]);
    expect(applyPatch(held, dayPatch(fresh, null))).toEqual(fresh);
    expect(applyPatch(null, dayPatch(fresh, null))).toEqual(fresh);
  });

  it("appends new samples and replaces the overlapping one", () => {
    const server = day([...held.points.slice(0, 2), sample(T + 360, { soc: 80 }), sample(T + 540)]);
    expect(applyPatch(held, dayPatch(server, T + 360))).toEqual(server);
  });

  it("asks for a resync when the patch starts after the newest sample held", () => {
    const server = day([...held.points, sample(T + 540), sample(T + 720)]);
    expect(applyPatch(held, dayPatch(server, T + 540))).toBe("resync");
  });

  it("asks for a resync when it holds another day or nothing", () => {
    const server = day([sample(T)]);
    expect(applyPatch({ ...held, date: "2026-12-19" }, dayPatch(server, T))).toBe("resync");
    expect(applyPatch(day([]), dayPatch(server, T))).toBe("resync");
    expect(applyPatch(null, dayPatch(server, T))).toBe("resync");
  });

  it("takes the grid spans and totals of the patch", () => {
    const server = { ...held, grid: [], totals: { use: 1, buy: 2, charge: 3, discharge: 4 } };
    expect(applyPatch(held, dayPatch(server, T + 360))).toMatchObject({ grid: [], totals: server.totals });
  });
});
