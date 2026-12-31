import { describe, expect, it } from "vitest";
import {
  addDays,
  calendarDayMs,
  dayAt,
  dayBounds,
  daysBetween,
  hourSlots,
  KYIV,
  monthBounds,
  selectSiteTimeZone,
  siteHourStart,
  siteParts,
} from "./siteTime";

const at = (iso: string) => Date.parse(iso) / 1000;

describe("station calendar", () => {
  it("rolls the day at Kyiv midnight in winter and summer", () => {
    expect(dayAt(at("2026-12-31T21:59:59Z"), KYIV)).toBe("2026-12-31");
    expect(dayAt(at("2026-12-31T22:00:00Z"), KYIV)).toBe("2027-01-01");
    expect(dayAt(at("2026-07-31T20:59:59Z"), KYIV)).toBe("2026-07-31");
    expect(dayAt(at("2026-07-31T21:00:00Z"), KYIV)).toBe("2026-08-01");
  });

  it("does calendar arithmetic on labels", () => {
    expect(monthBounds("2026-12-31")).toEqual(["2026-12-01", "2027-01-01"]);
    expect(calendarDayMs("2026-02-29")).toBeNull();
    expect(calendarDayMs("2026-1-01")).toBeNull();
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDays("2027-01-01", -1)).toBe("2026-12-31");
    expect(daysBetween("2026-12-30", "2027-01-02")).toEqual(["2026-12-30", "2026-12-31", "2027-01-01"]);
    expect(daysBetween("2026-12-30", "2026-12-30")).toEqual([]);
  });

  it("makes the spring day 23 hours and the autumn day 25", () => {
    expect(dayBounds("2026-03-29", KYIV)).toEqual([at("2026-03-28T22:00:00Z"), at("2026-03-29T21:00:00Z")]);
    expect(dayBounds("2026-10-25", KYIV)).toEqual([at("2026-10-24T21:00:00Z"), at("2026-10-25T22:00:00Z")]);
    expect(siteParts(at("2026-10-25T00:30:00Z"), KYIV).time).toBe("03:30:00");
    expect(siteParts(at("2026-10-25T01:30:00Z"), KYIV).time).toBe("03:30:00");
    expect(siteHourStart("2026-10-25", 6, KYIV)).toBe(at("2026-10-25T04:00:00Z"));
  });

  it("takes a valid configured zone and falls back to Kyiv", () => {
    expect(dayBounds("2026-03-29", selectSiteTimeZone("UTC"))).toEqual([
      at("2026-03-29T00:00:00Z"),
      at("2026-03-30T00:00:00Z"),
    ]);
    expect(selectSiteTimeZone("not/a-timezone")).toBe(KYIV);
    expect(selectSiteTimeZone(undefined)).toBe(KYIV);
  });
});

describe("hourSlots", () => {
  const lengths = (s: { starts: number[]; end: number }) => s.starts.map((t, i) => (s.starts[i + 1] ?? s.end) - t);

  it("gives 24 one-hour slots on an ordinary day", () => {
    const s = hourSlots("2026-12-20", KYIV);
    expect(s.starts).toHaveLength(24);
    expect(new Set(lengths(s))).toEqual(new Set([3600]));
    expect(s.hours).toEqual(Array.from({ length: 24 }, (_, h) => h));
  });

  it("gives 25 one-hour slots on the autumn day, with 03:00 twice", () => {
    const s = hourSlots("2026-10-25", KYIV);
    expect(s.starts).toHaveLength(25);
    expect(new Set(lengths(s))).toEqual(new Set([3600]));
    expect(s.hours.slice(0, 6)).toEqual([0, 1, 2, 3, 3, 4]);
    expect([s.starts[0], s.end]).toEqual(dayBounds("2026-10-25", KYIV));
  });

  it("gives 23 one-hour slots on the spring day, without 03:00", () => {
    const s = hourSlots("2026-03-29", KYIV);
    expect(s.starts).toHaveLength(23);
    expect(new Set(lengths(s))).toEqual(new Set([3600]));
    expect(s.hours.slice(0, 4)).toEqual([0, 1, 2, 4]);
  });
});
