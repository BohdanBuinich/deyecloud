import { expect, it } from "vitest";
import { deyeBaseUrl } from "./cloudflare.config";

it("only a release reaches the real Deye", () => {
  expect(["development", "preview"].map((mode) => new URL(deyeBaseUrl(mode)).hostname)).toEqual([
    "127.0.0.1",
    "127.0.0.1",
  ]);
  expect(["production", undefined].map((mode) => new URL(deyeBaseUrl(mode)).hostname)).toEqual([
    "eu1-developer.deyecloud.com",
    "eu1-developer.deyecloud.com",
  ]);
});
