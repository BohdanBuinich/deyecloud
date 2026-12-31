import { describe, expect, it } from "vitest";
import { NOW as T0 } from "../../../../test/support/readings";
import { chargeTimes, secondsToFull } from "./charging";

/** A charge from `from` % to full: a percent in 3 minutes up to 90, then in 6. */
function charge(t0: number, from: number) {
  const samples = [{ ts: t0, soc: from, batt_power: -16_000 }];
  for (let soc = from, ts = t0; soc < 100; soc++) {
    const slow = soc >= 90;
    if (slow) samples.push({ ts: ts + 180, soc, batt_power: -6500 });
    ts += slow ? 360 : 180;
    samples.push({ ts, soc: soc + 1, batt_power: soc + 1 === 100 ? 0 : soc + 1 >= 90 ? -6500 : -16_000 });
  }
  return samples;
}

describe("chargeTimes", () => {
  it("learns that charging slows near the top", () => {
    const times = chargeTimes(charge(T0, 70));
    expect(times[75]).toBe(180);
    expect(times[97]).toBe(360);
  });

  it("learns nothing across a gap, a discharge or a trickle", () => {
    expect(
      chargeTimes([
        { ts: T0, soc: 70, batt_power: -9000 },
        { ts: T0 + 3600, soc: 90, batt_power: -9000 },
      ]),
    ).toEqual({});
    expect(chargeTimes([90, 88, 86].map((soc, i) => ({ ts: T0 + i * 180, soc, batt_power: 3000 })))).toEqual({});
    expect(chargeTimes([90, 91, 92].map((soc, i) => ({ ts: T0 + i * 180, soc, batt_power: -60 })))).toEqual({});
  });
});

describe("chargeTimes over several charges", () => {
  it("evens out readings that show each time only in steps", () => {
    // 100 s a percent, read every 180 s, each charge at its own offset.
    const charges = [0, 50, 90, 130, 170].flatMap((offset, day) =>
      Array.from({ length: 30 }, (_, i) => {
        const ts = T0 + day * 86_400 + i * 180;
        return { ts, soc: Math.min(100, 50 + Math.floor((i * 180 + offset) / 100)), batt_power: -16_000 };
      }),
    );
    const times = Object.entries(chargeTimes(charges))
      .filter(([percent]) => +percent >= 55 && +percent < 95)
      .map(([, s]) => s);
    expect(times).toHaveLength(40);
    expect(times.reduce((sum, s) => sum + s, 0) / 40).toBeCloseTo(100, -1);
  });

  it("does not lose the time when the charge slips back a percent", () => {
    const slipping = [90, 91, 91, 90, 91, 92, 93].map((soc, i) => ({ ts: T0 + i * 180, soc, batt_power: -6500 }));
    expect(chargeTimes(slipping)).toEqual({ 91: 720, 92: 180 });
    expect(secondsToFull(slipping.slice(0, 5), { 91: 720, 92: 100 })).toBe(180 + 8 * 100);
  });
});

describe("secondsToFull", () => {
  const times = { 80: 180, 90: 360, 99: 900 };

  it("adds up the percents left, each like the nearest one seen", () => {
    // 98 and 99 are nearest to 99.
    expect(
      secondsToFull(
        [
          { ts: T0 - 180, soc: 97, batt_power: -6500 },
          { ts: T0, soc: 98, batt_power: -6500 },
        ],
        times,
      ),
    ).toBe(1800);
  });

  it("counts the time already spent at this percent", () => {
    const at99 = [0, 180, 360].map((s) => ({ ts: T0 + s, soc: 99, batt_power: -6500 }));
    expect(secondsToFull([{ ts: T0 - 180, soc: 98, batt_power: -6500 }, ...at99], times)).toBe(540);
  });

  it("does not count rest at this percent as charging", () => {
    const rested = [
      ...Array.from({ length: 200 }, (_, i) => ({ ts: T0 - (200 - i) * 180, soc: 99, batt_power: 0 })),
      { ts: T0, soc: 99, batt_power: -6500 },
    ];
    expect(secondsToFull(rested, times)).toBe(900);
  });

  it("predicts the charge it learned from", () => {
    const samples = charge(T0, 70);
    const left = secondsToFull(samples.slice(0, 6), chargeTimes(samples))!;
    expect(Math.abs(left - (samples.at(-1)!.ts - samples[5].ts))).toBeLessThan(300);
  });

  it("has no answer when full, not charging, or never seen charging", () => {
    expect(secondsToFull([{ ts: T0, soc: 100, batt_power: -600 }], times)).toBeNull();
    expect(secondsToFull([{ ts: T0, soc: 80, batt_power: 0 }], times)).toBeNull();
    expect(secondsToFull([{ ts: T0, soc: 80, batt_power: -9000 }], {})).toBeNull();
    expect(secondsToFull([], times)).toBeNull();
  });
});
