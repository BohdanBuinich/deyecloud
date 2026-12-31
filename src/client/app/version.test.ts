import { beforeEach, expect, it } from "vitest";
import { outdated, seenBuild } from "./version";

beforeEach(() => {
  outdated.value = false;
});

it("is outdated once the server names another build, and stays so", () => {
  seenBuild("b1", "b1");
  expect(outdated.value).toBe(false);
  seenBuild("b2", "b1");
  seenBuild("b1", "b1");
  expect(outdated.value).toBe(true);
});

it("ignores an answer without a build, and development builds", () => {
  for (const [server, own] of [
    [null, "b1"],
    ["", "b1"],
    ["dev", "b1"],
    ["b2", "dev"],
  ] as const)
    seenBuild(server, own);
  expect(outdated.value).toBe(false);
});
