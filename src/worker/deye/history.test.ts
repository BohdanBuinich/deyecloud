import { describe, expect, it } from "vitest";
import { fakeDeye } from "../../../test/support/deye";
import { station } from "../../../test/support/sql";
import { dayFrames, dayRange, dayTotals, monthTotals } from "./history";

const answering = (answer: object) => fakeDeye(station(), { "/station/history": answer }).deye;
const items = (...stationDataItems: object[]) => answering({ success: true, stationDataItems });
const item = (month: number, day: number, kwh = 1) => ({ year: 2026, month, day, generationValue: 0, consumptionValue: kwh,
  purchaseValue: kwh, gridValue: 0, chargeValue: kwh, dischargeValue: kwh });

it("asks for the day and the next one inside a month, the previous one at month end", () => {
  expect(dayRange("2026-12-20")).toEqual(["2026-12-20", "2026-12-21"]);
  expect(dayRange("2026-12-31")).toEqual(["2026-12-30", "2026-12-31"]);
});

describe("dayTotals", () => {
  it("takes the item of the asked day only", async () => {
    expect(await dayTotals(items(item(12, 20, 5), item(12, 21, 9)), "2026-12-20"))
      .toEqual({ day: "2026-12-20", gen: 0, use: 5, buy: 5, sell: 0, charge: 5, discharge: 5 });
    expect(await dayTotals(items(item(12, 21)), "2026-12-20")).toBeNull();
  });
  it("tells a refusal from a day without totals", async () => {
    await expect(dayTotals(answering({ success: false, code: 1, msg: "no" }), "2026-12-20")).rejects.toThrow("Deye /station/history refused: 1 no");
  });
});

it("reads frames that carry a time, with null for what is missing", async () => {
  expect(await dayFrames(items({ timeStamp: 1_797_000_000, consumptionPower: "900" }, { consumptionPower: 1 }), "2026-12-11"))
    .toEqual([{ ts: 1_797_000_000, gen: null, use: 900, grid: null, batt: null, soc: null }]);
});

describe("monthTotals", () => {
  it("reads full items and skips incomplete ones", async () => {
    expect(await monthTotals(items(item(11, 1, 3), { ...item(11, 2), chargeValue: null }), "2026-11"))
      .toEqual([{ day: "2026-11-01", gen: 0, use: 3, buy: 3, sell: 0, charge: 3, discharge: 3 }]);
  });
  it("refuses answers it cannot trust", async () => {
    await expect(monthTotals(items(item(11, 1), item(11, 1)), "2026-11")).rejects.toThrow("2026-11-01 twice");
    await expect(monthTotals(items(item(10, 1)), "2026-11")).rejects.toThrow("2026-10-01 in 2026-11");
    await expect(monthTotals(answering({ success: true }), "2026-11")).rejects.toThrow("answered without stationDataItems");
  });
});
