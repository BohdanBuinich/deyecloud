import { expect, it } from "vitest";
import { fakeDeye } from "../../../test/support/deye";
import { station } from "../../../test/support/sql";
import { inverterHistory } from "./inverter";

it("asks for five points at a time and joins the answers by time", async () => {
  const asked: string[][] = [];
  const { deye } = fakeDeye(station(), {
    "/device/historyRaw": ({ measurePoints }: { measurePoints: string[] }) => {
      asked.push(measurePoints);
      return {
        success: true,
        dataList: ["1797000180", "1797000000"].map((time) => ({
          time,
          itemList: measurePoints.map((key) => ({ key, value: "1", unit: "" })),
        })),
      };
    },
  });
  const past = await inverterHistory(deye, "SN", ["a", "b", "c", "d", "e", "f"], 1_797_000_000, 1_797_000_200);
  expect(asked).toEqual([["a", "b", "c", "d", "e"], ["f"]]);
  expect(past.map(({ at, points }) => [at, points.map(({ key }) => key).join("")])).toEqual([
    [1_797_000_000, "abcdef"],
    [1_797_000_180, "abcdef"],
  ]);
});

it("takes a period without readings for an empty one", async () => {
  const { deye } = fakeDeye(station(), { "/device/historyRaw": { success: true, dataList: null } });
  expect(await inverterHistory(deye, "SN", ["a"], 1, 2)).toEqual([]);
});
