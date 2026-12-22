import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { relayKey } from "../src/worker/crypto";
import { createRelay } from "./relay.ts";

const SECRET = "app-secret";
const open: ReturnType<typeof createRelay>[] = [];
afterEach(() => { for (const server of open.splice(0)) server.close(); });

async function relay(deye: typeof fetch) {
  const server = createRelay({ base: "https://deye.test/v1.0", appSecret: SECRET, fetch: deye });
  open.push(server);
  await new Promise<void>((resolve) => { server.listen(0, "127.0.0.1", resolve); });
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return (path: string, key = relayKey(SECRET), body: string | ReadableStream = '{"a":1}') =>
    fetch(origin + path, { method: "POST", headers: { "x-relay-key": key, authorization: "Bearer T" }, body, duplex: "half" });
}

describe("relay", () => {
  it("forwards every path the Worker calls, with its body and token, and returns Deye's answer", async () => {
    const deye = vi.fn<typeof fetch>(async () => Response.json({ success: false }, { status: 403 }));
    const send = await relay(deye);
    const paths = ["/account/token?appId=1", "/station/latest", "/station/device", "/station/alertList", "/station/history", "/device/latest", "/config/battery"];
    for (const path of paths) {
      const res = await send(path);
      expect([path, res.status, await res.json()]).toEqual([path, 403, { success: false }]);
    }
    expect(deye.mock.calls.map(([url]) => url)).toEqual(paths.map((p) => `https://deye.test/v1.0${p}`));
    const init = deye.mock.calls[1][1]!;
    expect(new Headers(init.headers).get("authorization")).toBe("Bearer T");
    expect(await new Response(init.body).text()).toBe('{"a":1}');
  });

  it("refuses control calls, other paths and callers without the key", async () => {
    const deye = vi.fn<typeof fetch>(async () => Response.json({}));
    const send = await relay(deye);
    for (const path of ["/order/sys/workMode/update", "/config/battery/update", "/", "/station/../order/x"]) expect((await send(path)).status).toBe(404);
    expect((await send("/station/latest", "wrong")).status).toBe(401);
    expect(deye).not.toHaveBeenCalled();
  });

  it("refuses a body larger than any call the Worker makes, whether or not its length is told", async () => {
    const deye = vi.fn<typeof fetch>(async () => Response.json({}));
    const server = await relay(deye);
    expect((await server("/station/latest", relayKey(SECRET), "x".repeat(65 * 1024))).status).toBe(413);
    expect((await server("/station/latest", relayKey(SECRET), new Blob(["x".repeat(65 * 1024)]).stream())).status).toBe(413);
    expect(deye).not.toHaveBeenCalled();
  });

  it("says so when Deye cannot be reached", async () => {
    const send = await relay(async () => { throw new Error("down"); });
    const res = await send("/station/latest");
    expect(res.status).toBe(502);
    expect(await res.json()).toMatchObject({ success: false, code: "relay" });
  });
});
