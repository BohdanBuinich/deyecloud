import { describe, it, expect } from "vitest";
import { savingsOf, savingsLabel, co2Of, treesOf } from "../economics";
import { DEFAULT_SETTINGS, hasTariff, settingsInHryvnia } from "../settings";

const S = { ...DEFAULT_SETTINGS, rate: 5, sellRate: 2, co2Factor: 0.5 };

describe("savingsOf (signed — the actual period bill delta)", () => {
  it("self-used energy × rate + export × sellRate", () => {
    expect(savingsOf({ use: 10, buy: 4, sell: 2 }, S)).toBe(34);
  });
  it("goes NEGATIVE when the grid supplied more than the house used (night battery charge)", () => {
    expect(savingsOf({ use: 5, buy: 8, sell: 0 }, S)).toBe(-15);
  });
  it("missing fields count as zero", () => {
    expect(savingsOf({}, S)).toBe(0);
  });
});

it("labels signed costs and savings in hryvnia", () => {
  expect(savingsLabel(120)).toEqual({ label: "Економія", text: "120\u00a0грн", negative: false });
  expect(savingsLabel(-75)).toEqual({ label: "Додаткові витрати", text: "−75\u00a0грн", negative: true });
  expect(savingsLabel(-0.4).negative).toBe(false);
});

it("does not treat legacy or unlabeled tariffs as UAH", () => {
  expect(hasTariff(S)).toBe(false);
  expect(hasTariff({ ...S, tariffCurrency: "THB" })).toBe(false);
  expect(hasTariff({ ...S, tariffCurrency: "UAH", rate: 0 })).toBe(false);
  expect(hasTariff({ ...S, tariffCurrency: "UAH" })).toBe(true);
  expect(settingsInHryvnia({ ...S, tariffCurrency: "THB" })).toEqual({});
});

describe("co2Of", () => {
  it("uses the user's factor when given", () => {
    expect(co2Of(100, { co2Factor: 0.42 })).toBeCloseTo(42);
  });
  it("does not assume a carbon factor without settings", () => {
    expect(co2Of(10)).toBe(0);
  });
  it("never returns negative", () => {
    expect(co2Of(-5, { co2Factor: 0.5 })).toBe(0);
  });
});

it("treesOf: 21 kg CO2 ≈ 1 tree-year", () => {
  expect(treesOf(42)).toBeCloseTo(2);
});
