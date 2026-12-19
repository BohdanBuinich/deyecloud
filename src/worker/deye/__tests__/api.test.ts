import { describe, expect, it } from "vitest";
import { dayEnergy, dayRange, deyeFailed, parseMonth, pointValue, toSec } from "../api";

describe("pointValue", () => {
  it("reads numbers and numeric strings, not blanks", () => {
    expect(pointValue("12.5")).toBe(12.5);
    expect(pointValue(0)).toBe(0);
    expect(pointValue(" ")).toBeUndefined();
    expect(pointValue("n/a")).toBeUndefined();
    expect(pointValue(null)).toBeUndefined();
  });
});

describe("toSec", () => {
  it("normalises seconds, milliseconds and offset timestamps", () => {
    expect(toSec(1_797_000_000)).toBe(1_797_000_000);
    expect(toSec(1_797_000_000_123)).toBe(1_797_000_000);
    expect(toSec("2026-12-20T10:00:00+02:00")).toBe(Date.parse("2026-12-20T08:00:00Z") / 1000);
  });
  it("rejects zone-less strings and impossible dates", () => {
    expect(toSec("2026-12-20 10:00:00")).toBeNull();
    expect(toSec("2026-02-30T10:00:00Z")).toBeNull();
    expect(toSec(0)).toBeNull();
  });
});

describe("dayRange", () => {
  it("asks for the day and the next one inside a month, the previous one at month end", () => {
    expect(dayRange("2026-12-20")).toEqual(["2026-12-20", "2026-12-21"]);
    expect(dayRange("2026-12-31")).toEqual(["2026-12-30", "2026-12-31"]);
  });
});

describe("dayEnergy", () => {
  const item = (day: number, v = 1) => ({ year: 2026, month: 12, day, generationValue: 0, consumptionValue: v, purchaseValue: v,
    gridValue: 0, chargeValue: v, dischargeValue: v });
  it("takes the item of the asked day only", () => {
    expect(dayEnergy({ success: true, stationDataItems: [item(20, 5), item(21, 9)] }, "2026-12-20"))
      .toEqual({ gen: 0, use: 5, buy: 5, sell: 0, charge: 5, discharge: 5 });
    expect(dayEnergy({ success: true, stationDataItems: [item(21)] }, "2026-12-20")).toBeNull();
    expect(dayEnergy({ success: false }, "2026-12-20")).toBeNull();
  });
});

describe("parseMonth", () => {
  const ok = (day: number) => ({ year: 2026, month: 11, day, generationValue: 0, consumptionValue: 3, purchaseValue: 2,
    gridValue: 0, chargeValue: 1, dischargeValue: 1 });
  it("reads full items and skips incomplete ones", () => {
    expect(parseMonth({ success: true, stationDataItems: [ok(1), { ...ok(2), chargeValue: null }] }, "2026-11"))
      .toEqual([{ day: "2026-11-01", gen: 0, use: 3, buy: 2, sell: 0, charge: 1, discharge: 1 }]);
  });
  it("refuses answers it cannot trust", () => {
    expect(() => parseMonth({ success: true, stationDataItems: [ok(1), ok(1)] }, "2026-11")).toThrow(/twice/);
    expect(() => parseMonth({ success: true, stationDataItems: [{ ...ok(1), month: 10 }] }, "2026-11")).toThrow(/not a day of/);
    expect(() => parseMonth({ success: true }, "2026-11")).toThrow(/not understood/);
  });
});

describe("deyeFailed", () => {
  it("names the failure of an envelope", () => {
    expect(deyeFailed({ success: true })).toBeNull();
    expect(deyeFailed({ success: false, code: 1, msg: "no" })).toBe("1 no");
    expect(deyeFailed({ success: true, status: 502 })).toBe("http 502");
    expect(deyeFailed(null)).toBe("no response");
  });
});
