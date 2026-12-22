import { expect, it } from "vitest";
import { buildId } from "./buildId.ts";

it("is the UTC time to the minute and the commit", () => {
  expect(buildId(new Date("2026-12-20T21:07:30Z"), "abc1234")).toBe("20261220T2107-abc1234");
});
