import { describe, expect, it } from "vitest";
import { parts } from "./backup.mjs";

describe("parts", () => {
  it("splits NDJSON at whole lines, each part under the limit, losing nothing", () => {
    const lines = Array.from({ length: 50 }, (_, i) => JSON.stringify({ ts: i, pad: "x".repeat(i % 7) }));
    const out = parts(lines.join("\n") + "\n", 100);
    expect(out.length).toBeGreaterThan(1);
    for (const p of out) expect(Buffer.byteLength(p)).toBeLessThanOrEqual(100);
    expect(out.join("").split("\n").filter(Boolean)).toEqual(lines);
  });

  it("keeps a file that fits as one part", () => {
    expect(parts('{"a":1}\n{"a":2}\n')).toEqual(['{"a":1}\n{"a":2}\n']);
  });
});
