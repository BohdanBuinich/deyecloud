import { describe, it, expect } from "vitest";
import { pointValue, toSec } from "../deye";

describe("pointValue — a reading is a finite number, nothing else", () => {
  it("absent forms → undefined (never 0)", () => {
    for (const v of [null, undefined, false, true, [], [0], {}, "", "   ", "N/A", "abc", NaN, Infinity]) expect(pointValue(v)).toBeUndefined();
  });
  it("numeric strings and numbers → numbers; a real 0 stays 0", () => {
    expect(pointValue("0")).toBe(0); expect(pointValue(0)).toBe(0);
    expect(pointValue("79")).toBe(79); expect(pointValue(" -107.8 ")).toBeCloseTo(-107.8);
  });
});

describe("toSec — Deye timestamps in s or ms, absent → null", () => {
  it("accepts the documented date-time format only with an explicit offset", () => {
    expect(toSec("2026-12-19T19:00:00+02:00")).toBe(1797699600);
    expect(toSec("2026-12-19T17:00:00.123Z")).toBe(1797699600);
    expect(toSec("2026-12-19T19:00:00")).toBeNull();
    expect(toSec("2026-02-31T19:00:00Z")).toBeNull();
  });
  it("normalises", () => {
    expect(toSec(1_790_000_000)).toBe(1_790_000_000);
    expect(toSec("1790000000123")).toBe(1_790_000_000);
    expect(toSec("")).toBeNull(); expect(toSec(0)).toBeNull(); expect(toSec(undefined)).toBeNull();
  });
});
