import { describe, expect, it } from "vitest";
import { addDays, calendarDayMs, dayAt, dayBounds, KYIV, monthBounds, selectSiteTimeZone, siteHourStart, siteParts } from "../siteTime";

const seconds = (iso: string) => Date.parse(iso) / 1000;

describe("the station calendar", () => {
  it("rolls the Kyiv month at local midnight in winter and summer", () => {
    expect(dayAt(seconds("2026-12-31T21:59:59Z"), KYIV)).toBe("2026-12-31");
    expect(dayAt(seconds("2026-12-31T22:00:00Z"), KYIV)).toBe("2027-01-01");
    expect(dayAt(seconds("2026-07-31T20:59:59Z"), KYIV)).toBe("2026-07-31");
    expect(dayAt(seconds("2026-07-31T21:00:00Z"), KYIV)).toBe("2026-08-01");
    expect(monthBounds("2026-12-31")).toEqual(["2026-12-01", "2027-01-01"]);
    expect(calendarDayMs("2026-02-29")).toBeNull();
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
  });

  it("makes the Kyiv spring and autumn days 23 and 25 hours", () => {
    expect(dayBounds("2026-03-29", KYIV)).toEqual([seconds("2026-03-28T22:00:00Z"), seconds("2026-03-29T21:00:00Z")]);
    expect(dayBounds("2026-10-25", KYIV)).toEqual([seconds("2026-10-24T21:00:00Z"), seconds("2026-10-25T22:00:00Z")]);
    expect(siteParts(seconds("2026-10-25T00:30:00Z"), KYIV).time).toBe("03:30:00");
    expect(siteParts(seconds("2026-10-25T01:30:00Z"), KYIV).time).toBe("03:30:00");
    expect(siteHourStart("2026-10-25", 6, KYIV)).toBe(seconds("2026-10-25T04:00:00Z"));
  });

  it("accepts an explicit valid site timezone independently of interface language", () => {
    const zone = selectSiteTimeZone("UTC");
    expect(dayBounds("2026-03-29", zone)).toEqual([seconds("2026-03-29T00:00:00Z"), seconds("2026-03-30T00:00:00Z")]);
    expect(selectSiteTimeZone("not/a-timezone")).toBe(KYIV);
    expect(selectSiteTimeZone(undefined)).toBe(KYIV);
  });
});
