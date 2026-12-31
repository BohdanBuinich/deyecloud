import { describe, expect, it } from "vitest";
import { makeReporter } from "./report";

function setup() {
  const sent: { build: string; events: { k: string }[] }[] = [];
  const r = makeReporter({
    build: "b1",
    send: (body) => {
      sent.push(JSON.parse(body));
    },
  });
  return { r, sent };
}

describe("loading reports", () => {
  it("sends queued events with the build, at most 20 at a time", () => {
    const { r, sent } = setup();
    for (let i = 0; i < 25; i++) r.add({ k: "ws", n: i });
    r.flush();
    r.flush();
    expect(sent.map((b) => [b.build, b.events.length])).toEqual([
      ["b1", 20],
      ["b1", 5],
    ]);
  });

  it("sends nothing when there is nothing new", () => {
    const { r, sent } = setup();
    r.flush();
    expect(sent).toEqual([]);
  });

  it("sends a build mismatch at once, before the page reloads", () => {
    const { r, sent } = setup();
    r.add({ k: "skew", own: "b1", server: "b2" });
    expect(sent).toEqual([{ build: "b1", events: [{ k: "skew", own: "b1", server: "b2" }] }]);
  });

  it("stops queueing after 100 events in one page", () => {
    const { r, sent } = setup();
    for (let i = 0; i < 150; i++) r.add({ k: "error", n: i });
    for (let i = 0; i < 10; i++) r.flush();
    expect(sent.flatMap((b) => b.events)).toHaveLength(100);
  });
});
