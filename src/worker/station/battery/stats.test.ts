import { expect, it } from "vitest";
import { median, quantile } from "./stats";

it("median is the middle, or halfway between the middle two", () => {
  expect(median([9, 1, 5])).toBe(5);
  expect(median([58, 66])).toBe(62);
  expect(median([66, 58, 64, 60])).toBe(62);
  expect(median([])).toBeNull();
});

it("quantile is a value that the share does not exceed", () => {
  expect(quantile([5, 1, 4, 2, 3], 0.9)).toBe(5);
  expect(quantile([], 0.9)).toBeNull();
});
