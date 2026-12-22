import { describe, expect, it } from "vitest";
import { number, seconds } from "./values";

it("reads numbers and numeric strings, not blanks", () => {
  expect(["12.5", 0, " ", "n/a", null].map(number)).toEqual([12.5, 0, null, null, null]);
});

describe("seconds", () => {
  it("normalises seconds, milliseconds and offset timestamps", () => {
    expect(seconds(1_797_000_000)).toBe(1_797_000_000);
    expect(seconds(1_797_000_000_123)).toBe(1_797_000_000);
    expect(seconds("2026-12-20T10:00:00+02:00")).toBe(Date.parse("2026-12-20T08:00:00Z") / 1000);
  });
  it("rejects zone-less strings and impossible dates", () => {
    expect(["2026-12-20 10:00:00", "2026-02-30T10:00:00Z", 0].map(seconds)).toEqual([null, null, null]);
  });
});
