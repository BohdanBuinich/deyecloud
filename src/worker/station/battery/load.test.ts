import { describe, expect, it } from "vitest";
import { hoursFor, recentLoad, runtime } from "./load";

const AT = 1_798_000_000;
/** A reading every three minutes of the last `hours`, oldest first. */
const readings = (watts: (hoursAgo: number) => number | null, hours = 24) =>
  Array.from({ length: hours * 20 }, (_, i) => ({
    ts: AT - (hours * 20 - 1 - i) * 180,
    use_power: watts((hours * 20 - 1 - i) / 20),
  }));

describe("recentLoad", () => {
  it("is the day's average and the hour's median", () => {
    const load = recentLoad(
      readings((ago) => (ago < 1 ? 2000 : 3200)),
      AT,
    )!;
    expect(load.hour).toBe(2000);
    expect(load.day).toBeCloseTo(3150, 0);
  });

  it("does not take a lift for a new load", () => {
    expect(
      recentLoad(
        readings((ago) => (ago < 0.15 ? 9400 : 3200)),
        AT,
      )!.hour,
    ).toBe(3200);
  });

  it("falls back on the day when the last hour is missing", () => {
    expect(
      recentLoad(
        readings((ago) => (ago < 1 ? null : 3200)),
        AT,
      ),
    ).toEqual({ day: 3200, hour: 3200, partial: false });
  });

  it("does not judge the hour by a few readings after a gap", () => {
    const lift = recentLoad(
      readings((ago) => (ago === 0 ? 9400 : ago < 2 ? null : 3200)),
      AT,
    )!;
    expect(lift.hour).toBe(lift.day);
    expect(lift.day).toBeLessThan(3250);
  });

  it("does not take hours without output for a low load", () => {
    expect(
      recentLoad(
        readings((ago) => (ago > 1 && ago < 9 ? 0 : 3200)),
        AT,
      ),
    ).toMatchObject({ day: 3200, hour: 3200 });
    expect(
      recentLoad(
        readings((ago) => (ago < 9 ? 0 : 3200)),
        AT,
      ),
    ).toMatchObject({ day: 3200, hour: 3200 });
  });

  it("marks a day known by less than half", () => {
    expect(
      recentLoad(
        readings(() => 3200, 11),
        AT,
      ),
    ).toMatchObject({ day: 3200, partial: true });
    expect(
      recentLoad(
        readings(() => 3200, 13),
        AT,
      ),
    ).toMatchObject({ partial: false });
    expect(recentLoad(readings(() => 9400).slice(-3), AT)).toBeNull();
  });

  it("says nothing without readings, with old ones only, or when nothing is drawn all day", () => {
    expect(recentLoad([], AT)).toBeNull();
    expect(recentLoad([{ ts: AT - 90_000, use_power: 3000 }], AT)).toBeNull();
    expect(
      recentLoad(
        readings(() => 0),
        AT,
      ),
    ).toBeNull();
  });
});

describe("hoursFor", () => {
  it("is energy over power for a steady load", () => {
    expect(hoursFor(46.5, { day: 3100, hour: 3100 })).toBeCloseTo(15, 5);
  });

  it("lets a quiet hour lengthen the night a little, not in proportion", () => {
    const hours = hoursFor(46.5, { day: 3100, hour: 1900 });
    expect(hours).toBeCloseTo(15 + (2 * 1200) / 3100, 2); // proportion would say 24 h
  });

  it("gives an answer when the output is off just now", () => {
    expect(hoursFor(3.1, { day: 3100, hour: 0 })).toBeGreaterThan(1);
    expect(hoursFor(3.1, { day: 3100, hour: 0 })).toBeLessThan(3);
  });
});

describe("runtime", () => {
  it("spreads the estimate by the margin", () => {
    const { expected, from, to } = runtime(31, { day: 3100, hour: 3100 }, 0.15);
    expect([expected, from, to].map((h) => Math.round(h * 100) / 100)).toEqual([10, 8.5, 11.5]);
  });

  it("starts from the raised load when another motor may stay on", () => {
    const { from, to } = runtime(31, { day: 3100, hour: 6200 }, 0.1);
    expect(from).toBeCloseTo(5, 5);
    expect(to).toBeGreaterThan(8);
  });
});
