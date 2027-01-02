import { describe, expect, it } from "vitest";
import type { Sample, Span } from "../../shared/power";
import { addUp, batteryShare, energyBetween, energyOfTotals, roundedEnergy, supplies, used } from "./energy";
import { roundKwh } from "./format";

const T0 = 1_766_095_200; // a midnight-aligned base
const MIN = 60;
const sample = (min: number, use: number | null, batt: number | null, volts: number | null = 230): Sample => ({
  ts: T0 + min * MIN,
  use_power: use,
  grid_power: null,
  batt_power: batt,
  soc: 100,
  grid_v: volts,
});
const stretch = (from: number, to: number, on: boolean | null): Span => ({
  from: T0 + from * MIN,
  to: T0 + to * MIN,
  on,
});
/** Watts over the 6 minutes one sample stands for, a tenth of an hour: 1000 W give 0.1 kWh. */
const oneSample = (on: boolean | null, use: number | null, batt: number | null) =>
  energyBetween(supplies([sample(0, use, batt), sample(6, 0, 0)], [stretch(0, 6, on)]), T0, T0 + 6 * MIN);

describe("energy as it is written", () => {
  it.each([
    [{ grid: 26.5, batt: 2.5 }, Math.round, { grid: 26, batt: 3 }],
    [{ grid: 2.5, batt: 26.5 }, Math.round, { grid: 3, batt: 26 }],
    [{ grid: 0.14, batt: 0.14 }, roundKwh, { grid: 0.2, batt: 0.1 }],
    [{ grid: 5, batt: 0.03 }, roundKwh, { grid: 5, batt: 0.03 }],
    [{ grid: 0, batt: 7.4 }, Math.round, { grid: 0, batt: 7 }],
  ])("%o adds up once rounded", (energy, round, written) => {
    expect(roundedEnergy(energy, round)).toEqual(written);
  });
});

describe("where a sample's power came from", () => {
  it("off mains is all from the battery, though its own reading lags behind the load", () => {
    for (const [use, batt] of [
      [1767, 1740],
      [10_664, 7810],
      [900, null],
    ] as const) {
      const energy = oneSample(false, use, batt);
      expect(energy.grid).toBe(0);
      expect(energy.batt).toBeCloseTo(use / 10_000, 6);
    }
  });
  it("on mains is from the battery as far as it discharges, and from the grid beyond that", () => {
    const energy = oneSample(true, 1000, 400);
    expect(energy.grid).toBeCloseTo(0.06, 6);
    expect(energy.batt).toBeCloseTo(0.04, 6);
  });
  it("on mains takes nothing from an idle battery's noise, nor from one that charges", () => {
    for (const batt of [10, -2000])
      expect(oneSample(true, 1000, batt)).toEqual({ grid: expect.closeTo(0.1, 6), batt: 0 });
  });
  it("never gives the building more than it used", () => {
    expect(oneSample(true, 1000, 5000)).toEqual({ grid: 0, batt: expect.closeTo(0.1, 6) });
    expect(oneSample(false, null, 500)).toEqual({ grid: 0, batt: 0 });
  });
  it("follows the station's stretch where the sample itself cannot tell", () => {
    const idle = [sample(0, 1000, 5, null), sample(6, 0, 0)];
    expect(energyBetween(supplies(idle, [stretch(0, 6, false)]), T0, T0 + 6 * MIN).grid).toBe(0);
  });
});

describe("energy between two times", () => {
  it("counts each sample until the next one, for 10 minutes at most", () => {
    const flows = supplies([sample(0, 1000, 0), sample(30, 1000, 0)], [stretch(0, 60, true)]);
    expect(used(energyBetween(flows, T0, T0 + 30 * MIN))).toBeCloseTo(1 / 6, 6);
  });
  it("counts only the part of a sample inside them", () => {
    const flows = supplies([sample(0, 1000, 0), sample(6, 1000, 0)], [stretch(0, 12, true)]);
    expect(used(energyBetween(flows, T0 + 3 * MIN, T0 + 6 * MIN))).toBeCloseTo(0.05, 6);
  });
});

describe("energy of a day's or a month's totals", () => {
  it("splits what was used by what the battery gave", () => {
    expect(energyOfTotals({ use: 38, buy: 37, discharge: 17 })).toEqual({ grid: 21, batt: 17 });
    expect(energyOfTotals({ use: 8, buy: 12, discharge: 10 })).toEqual({ grid: 0, batt: 8 });
  });
  it("takes no more from the grid than was bought: rounded totals of a day off mains leave a rest", () => {
    expect(energyOfTotals({ use: 21, buy: 0, discharge: 20 })).toEqual({ grid: 0, batt: 21 });
  });
  it("does without the figures Deye left out, but not without the use", () => {
    expect(energyOfTotals({ use: 20, buy: null, discharge: 5 })).toEqual({ grid: 15, batt: 5 });
    expect(energyOfTotals({ use: 20, buy: 25, discharge: null })).toEqual({ grid: 20, batt: 0 });
    expect(energyOfTotals({ use: null, buy: 3, discharge: 3 })).toBeNull();
  });
});

it("adds up, and tells the battery's share", () => {
  const total = addUp([
    { grid: 1, batt: 2 },
    { grid: 2, batt: 3 },
  ]);
  expect(total).toEqual({ grid: 3, batt: 5 });
  expect(used(total)).toBe(8);
  expect(batteryShare(total)).toBe(0.625);
  expect(batteryShare(addUp([]))).toBe(0);
});
