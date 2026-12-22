import { describe, expect, it } from "vitest";
import { holdingQuery, parseHolding } from "./live";

const parse = (query: string) => parseHolding(new URL(`https://x.test/api/live${query}`));

describe("holding query", () => {
  it("round-trips the day and newest sample a page holds", () => {
    expect(parse(holdingQuery({ date: "2026-12-20", after: 1_797_789_000 }))).toEqual({ date: "2026-12-20", after: 1_797_789_000 });
    expect(parse(holdingQuery({ date: null, after: null }))).toEqual({ date: null, after: null });
  });

  it("is null for a page of the old protocol", () => {
    expect(parse("")).toBeNull();
    expect(parse("?v=1")).toBeNull();
  });

  it("drops a malformed day or sample time", () => {
    expect(parse("?v=3&date=2026-1-1&after=5")).toEqual({ date: null, after: null });
    expect(parse("?v=3&date=2026-12-20&after=abc")).toEqual({ date: "2026-12-20", after: null });
    expect(parse("?v=3&date=2026-12-20")).toEqual({ date: "2026-12-20", after: null });
  });
});
