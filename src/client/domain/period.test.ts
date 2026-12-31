import { describe, expect, it } from "vitest";
import type { MonthRow, YearRow } from "../../shared/contract";
import { averageTotal, longestOutages, monthSummary, periodKey, shiftPeriod, yearSummary } from "./period";

const day = (day: string, values: Partial<MonthRow> = {}): MonthRow => ({
  day,
  use: null,
  buy: null,
  charge: null,
  discharge: null,
  outage_min: null,
  known_min: null,
  ...values,
});
const month = (month: string, values: Partial<YearRow> = {}): YearRow => ({
  month,
  use: null,
  buy: null,
  charge: null,
  discharge: null,
  days: 1,
  outage_min: null,
  known_min: null,
  ...values,
});

describe("history periods", () => {
  it("uses the selected language for labels without changing the selected dates", () => {
    const a = yearSummary("2026-01-01", [month("2026-03", { use: 50 })], "2026-03-30", "en");
    expect(a.items[2]).toMatchObject({ label: "March", current: true });
  });
  it("crosses leap days and year boundaries without carrying the day of month forward", () => {
    expect(shiftPeriod("day", "2024-02-28", 1)).toBe("2024-02-29");
    expect(shiftPeriod("month", "2024-01-31", 1)).toBe("2024-02-01");
    expect(shiftPeriod("month", "2024-01-31", -1)).toBe("2023-12-01");
    expect(shiftPeriod("year", "2024-02-29", 1)).toBe("2025-01-01");
    expect(periodKey("month", "2024-02-29")).toBe("2024-02");
    expect(periodKey("year", "2024-02-29")).toBe("2024");
  });

  it("rolls up observed days, distinguishes no energy from zero, and excludes future rows", () => {
    const a = monthSummary(
      "2024-02-01",
      [
        day("2024-02-03", { use: 8, buy: 12, discharge: 10, outage_min: 35, known_min: 780 }),
        day("2024-02-04", { outage_min: 75, known_min: 120 }),
        day("2024-02-28", { use: 0, outage_min: 0, known_min: 60 }),
        day("2024-02-29", { use: 100, buy: 100, outage_min: 600, known_min: 600 }),
      ],
      "2024-02-28",
    );
    expect(a).toMatchObject({ energy: { grid: 0, batt: 8 }, buy: 12, outMin: 110, knownMin: 960, withOutages: 2 });
    expect(a.items).toHaveLength(29);
    expect(a.items[1]).toBeNull();
    expect(a.items[3]).toMatchObject({ energy: null, outMin: 75 });
    expect(a.items[27]).toMatchObject({ energy: { grid: 0, batt: 0 }, outMin: 0, current: true });
    expect(a.items[28]).toBeNull();
    expect(longestOutages(a.items).map((o) => o.outMin)).toEqual([75, 35]);
  });

  it("includes only the requested year's months through the current month", () => {
    const a = yearSummary(
      "2026-01-01",
      [
        month("2025-12", { use: 700, buy: 300, known_min: 400 }),
        month("2026-01", { use: 30, buy: 24, discharge: 6, outage_min: 0, known_min: 0 }),
        month("2026-03", { use: 50, buy: 37, discharge: 13, outage_min: 45, known_min: 180 }),
        month("2026-04", { use: 300, buy: 100, known_min: 500 }),
      ],
      "2026-03-30",
    );
    expect(a).toMatchObject({ energy: { grid: 61, batt: 19 }, buy: 61, outMin: 45, knownMin: 180, withOutages: 1 });
    expect(a.items).toHaveLength(12);
    expect(a.items[0]).toMatchObject({ outMin: null, current: false });
    expect(a.items[2]).toMatchObject({ label: "Березень", current: true });
    expect(a.items[3]).toBeNull();
  });

  it("knows no energy when no day of the period has any", () => {
    expect(
      monthSummary("2024-02-01", [day("2024-02-04", { outage_min: 75, known_min: 120 })], "2024-02-28").energy,
    ).toBeNull();
  });

  it("averages whole days only: today is still filling up", () => {
    const rows = [
      day("2026-12-01", { use: 30 }),
      day("2026-12-02", { use: 20 }),
      day("2026-12-03", { outage_min: 60 }),
      day("2026-12-04", { use: 1 }),
    ];
    expect(averageTotal(monthSummary("2026-12-01", rows, "2026-12-04").items)).toBe(25);
    expect(averageTotal(monthSummary("2026-12-01", rows, "2026-12-05").items)).toBe(17);
    expect(averageTotal(monthSummary("2026-12-01", [day("2026-12-01", { use: 3 })], "2026-12-01").items)).toBeNull();
  });

  it("averages whole months only: neither the running month nor one with missing days", () => {
    const rows = [
      month("2028-01", { use: 90, days: 12 }),
      month("2028-02", { use: 580, days: 29 }),
      month("2028-03", { use: 620, days: 31 }),
      month("2028-04", { use: 40, days: 30 }),
    ];
    const a = yearSummary("2028-01-01", rows, "2028-04-30");
    expect(averageTotal(a.items)).toBe(600);
    expect(a.energy).toEqual({ grid: 1330, batt: 0 });
    expect(averageTotal(yearSummary("2028-01-01", rows.slice(0, 1), "2028-04-30").items)).toBeNull();
  });
});
