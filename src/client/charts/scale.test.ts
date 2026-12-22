import { expect, it } from "vitest";
import { niceAxis, valueRange } from "./scale";

it("ends an axis on a round step at or above the highest value", () => {
  expect(niceAxis(1)).toEqual({ max: 1, step: 0.25 });
  expect(niceAxis(37)).toEqual({ max: 40, step: 10 });
});

it("gives values room, keeps a given range, and does not go below zero without need", () => {
  expect(valueRange([48, 52])).toEqual([46, 54]);
  expect(valueRange([1, 60])[0]).toBe(0);
  expect(valueRange([20, 270], [0, 260])).toEqual([0, 270]);
});
