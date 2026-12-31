import * as v from "valibot";
import { expect, it } from "vitest";
import { list, Name, Num, number, Seconds } from "./values";

it("reads numbers and numeric strings, not blanks", () => {
  expect(["12.5", 0, " ", "n/a", null].map(number)).toEqual([12.5, 0, null, null, null]);
});

it("reads Unix seconds from a number or its text, and nothing else", () => {
  expect([1_797_000_000, "1797000000"].map((x) => v.parse(Seconds, x))).toEqual([1_797_000_000, 1_797_000_000]);
  expect([0, "2026-12-20 10:00:00", null].map((x) => v.is(Seconds, x))).toEqual([false, false, false]);
});

it("leaves out items without what makes them one, and gives null for a missing figure", () => {
  const Items = list(v.object({ name: Name, w: Num }));
  expect(v.parse(Items, [{ name: "a", w: "5" }, { w: 1 }, null, { name: "b" }])).toEqual([
    { name: "a", w: 5 },
    { name: "b", w: null },
  ]);
  expect(v.is(Items, undefined)).toBe(false);
});
