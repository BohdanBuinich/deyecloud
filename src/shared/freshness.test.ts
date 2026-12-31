import { describe, expect, it } from "vitest";
import { CLOCK_TOLERANCE_S, freshness, isObservationTime, observedAtOf, STALE_AFTER_S } from "./freshness";

const NOW = 1_790_000_000;

describe("freshness", () => {
  it("is current up to the stale threshold, inclusive", () => {
    expect(freshness(NOW - 60, NOW)).toBe("current");
    expect(freshness(NOW - STALE_AFTER_S, NOW)).toBe("current");
  });

  it("is stale past the threshold, however recently the timestamp moved", () => {
    expect(freshness(NOW - STALE_AFTER_S - 1, NOW)).toBe("stale");
    expect(freshness(NOW - 4 * 86_400 + 300, NOW)).toBe("stale");
  });

  it("is unavailable without a usable timestamp", () => {
    for (const at of [null, undefined, 0, -5, Number.NaN]) expect(freshness(at, NOW)).toBe("unavailable");
  });

  it("allows a minute of clock difference ahead, not more", () => {
    expect(freshness(NOW + CLOCK_TOLERANCE_S, NOW)).toBe("current");
    expect(freshness(NOW + CLOCK_TOLERANCE_S + 1, NOW)).toBe("unavailable");
    expect(isObservationTime(NOW + CLOCK_TOLERANCE_S + 1, NOW)).toBe(false);
  });

  it("uses one threshold of 12 minutes for the station and the dashboard", () => {
    expect(STALE_AFTER_S).toBe(12 * 60);
  });
});

describe("observedAtOf", () => {
  const station = NOW,
    device = NOW - 4 * 86_400;

  it("takes the time of the only contributing source", () => {
    expect(
      observedAtOf([
        { used: false, ts: station },
        { used: true, ts: device },
      ]),
    ).toBe(device);
    expect(
      observedAtOf([
        { used: true, ts: station },
        { used: false, ts: null },
      ]),
    ).toBe(station);
  });

  it("takes the oldest when several sources contribute", () => {
    expect(
      observedAtOf([
        { used: true, ts: station },
        { used: true, ts: device },
      ]),
    ).toBe(device);
  });

  it("is null when a contributing source has no timestamp, or nothing contributed", () => {
    expect(
      observedAtOf([
        { used: true, ts: station },
        { used: true, ts: null },
      ]),
    ).toBeNull();
    expect(observedAtOf([{ used: false, ts: station }])).toBeNull();
  });
});
