import { describe, expect, it } from "vitest";
import { clientReport } from "./clientReport";

const post = (body: string, headers: Record<string, string> = { "Content-Type": "application/json" }) =>
  new Request("https://monitor.test/api/_client", { method: "POST", body, headers });

async function run(req: Request, allowed = true) {
  const lines: string[] = [],
    keys: string[] = [];
  const limiter = {
    limit: async ({ key }: { key: string }) => {
      keys.push(key);
      return { success: allowed };
    },
  };
  const res = await clientReport(req, { limiter, log: (l) => lines.push(l) });
  return { status: res.status, logged: lines.map((l) => JSON.parse(l)), keys };
}

describe("client reports", () => {
  it("logs the build and well-formed events, and answers 204", async () => {
    const out = await run(
      post(
        JSON.stringify({
          build: "b1",
          events: [
            { k: "first", t: 812, via: "ws", cached: true },
            { k: "ws", t: 9000, code: 1006, n: 2 },
          ],
        }),
      ),
    );
    expect({ status: out.status, logged: out.logged }).toEqual({
      status: 204,
      logged: [
        {
          client: {
            build: "b1",
            events: [
              { k: "first", t: 812, via: "ws", cached: true },
              { k: "ws", t: 9000, code: 1006, n: 2 },
            ],
          },
        },
      ],
    });
  });

  it("drops fields that are not short scalars and events without a short name", async () => {
    const long = "x".repeat(500);
    const out = await run(
      post(
        JSON.stringify({
          build: "b1",
          events: [
            { k: "error", t: 1, msg: long, nested: { a: 1 }, list: [1], ok: null },
            { k: "a-name-that-is-far-too-long-to-be-real", t: 2 },
            { t: 3 },
            "junk",
          ],
        }),
      ),
    );
    expect(out.logged[0].client.events).toEqual([{ k: "error", t: 1, msg: "x".repeat(120) }]);
  });

  it("keeps at most 20 events", async () => {
    const events = Array.from({ length: 30 }, (_, i) => ({ k: "ws", t: i }));
    const out = await run(post(JSON.stringify({ build: "b1", events })));
    expect(out.logged[0].client.events).toHaveLength(20);
  });

  it("refuses bodies that are not a report, too large, or not POST", async () => {
    expect((await run(post("not json"))).status).toBe(400);
    expect((await run(post(JSON.stringify({ build: "b1" })))).status).toBe(400);
    expect((await run(post(JSON.stringify({ build: "b1", events: [], pad: "x".repeat(9000) })))).status).toBe(413);
    const get = await clientReport(new Request("https://monitor.test/api/_client"), { log: () => {} });
    expect(get.status).toBe(405);
  });

  it("refuses a client over its limit before reading the body, and logs nothing", async () => {
    const out = await run(
      post(JSON.stringify({ build: "b1", events: [{ k: "ws", t: 1 }] }), { "CF-Connecting-IP": "192.0.2.7" }),
      false,
    );
    expect(out).toEqual({ status: 429, logged: [], keys: ["192.0.2.7"] });
  });

  it("refuses a declared length over the limit without reading it", async () => {
    const req = post("{}", { "Content-Length": "100000" });
    expect((await run(req)).status).toBe(413);
    expect(req.bodyUsed).toBe(false);
  });

  it("logs nothing it refused", async () => {
    expect((await run(post("[]"))).logged).toEqual([]);
  });
});
