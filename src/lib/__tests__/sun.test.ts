import { describe, it, expect, vi } from "vitest";
import { sunInfo } from "../../worker/sun";
import { siteHour, siteClock, siteToday } from "../format";

// Kyiv, fixed dates — NOAA/Haurwitz outputs must stay inside tight physical
// bands. A silent numeric regression here is exactly what these tests exist for.
const STATION = { lat: 50.45, lng: 30.52 };
const atUTC = (iso: string) => new Date(iso).getTime();
const mins = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

describe("sunInfo (Kyiv)", () => {
  it("equinox (2026-03-20): ~12h day, rise/set near 06:00/18:00 local", () => {
    const s = sunInfo(STATION.lat, STATION.lng, 120, atUTC("2026-03-20T10:00:00Z"));
    expect(s.dayHours).toBeGreaterThan(11.7);
    expect(s.dayHours).toBeLessThan(12.4);
    expect(Math.abs(mins(s.rise) - 6 * 60)).toBeLessThan(35);
    expect(Math.abs(mins(s.set) - 18 * 60)).toBeLessThan(35);
  });
  it("august: PSH in the physical clear-sky band, noon sun high", () => {
    const s = sunInfo(STATION.lat, STATION.lng, 180, atUTC("2026-08-23T09:00:00Z"));
    expect(s.psh).toBeGreaterThan(4);
    expect(s.psh).toBeLessThan(8);
    expect(s.noonElev).toBeGreaterThan(45);
    expect(s.noonGhi).toBeGreaterThan(700);
    expect(s.noonGhi).toBeLessThan(1100);
  });
  it("peak window sits inside daylight and brackets solar noon", () => {
    const s = sunInfo(STATION.lat, STATION.lng, 180, atUTC("2026-08-23T09:00:00Z"));
    expect(mins(s.peakStart)).toBeGreaterThan(mins(s.rise));
    expect(mins(s.peakEnd)).toBeLessThan(mins(s.set));
    expect(mins(s.peakStart)).toBeLessThan(mins(s.noon));
    expect(mins(s.peakEnd)).toBeGreaterThan(mins(s.noon));
  });
  it("december day is shorter than june day (season follows declination)", () => {
    const dec = sunInfo(STATION.lat, STATION.lng, 120, atUTC("2026-12-21T10:00:00Z"));
    const jun = sunInfo(STATION.lat, STATION.lng, 180, atUTC("2026-06-21T09:00:00Z"));
    expect(dec.dayHours).toBeLessThan(jun.dayHours);
  });
});

describe("Kyiv clock helpers (viewer-timezone independence)", () => {
  it("renders summer local time from a UTC timestamp", () => {
    expect(siteClock(atUTC("2026-08-23T09:30:00Z") / 1000)).toBe("12:30");
  });
  it("crosses midnight correctly", () => {
    expect(siteHour(atUTC("2026-08-23T21:30:00Z") / 1000)).toBeCloseTo(0.5);
  });
  it("straddles the Kyiv day boundary at a month end", () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-08-31T20:30:00Z"));
      expect(siteToday()).toBe("2026-08-31");
      vi.setSystemTime(new Date("2026-08-31T21:30:00Z"));
      expect(siteToday()).toBe("2026-09-01");
    } finally { vi.useRealTimers(); }
  });
});
