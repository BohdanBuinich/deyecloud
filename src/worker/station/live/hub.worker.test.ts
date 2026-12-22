import { runDurableObjectAlarm } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { dayAt } from "../../../shared/siteTime";
import { decodeSamples } from "../../../shared/contract";
import { call, openSocket, ORIGIN, stationStub } from "../../../../test/support/worker";
import { LiveHub, MAX_SOCKETS, MESSAGES_PER_MINUTE } from "./hub";
import type { StationView } from "./view";

const upgrade = (query: string, origin = ORIGIN) => call(`/api/live${query}`, { headers: { Upgrade: "websocket", Origin: origin } });
const today = () => dayAt(Date.now() / 1000, "Europe/Kyiv");

describe("live socket", () => {
  it("greets a page with the build, the server's time, the status and today", async () => {
    const s = await openSocket();
    const hello = await s.next();
    expect(hello).toMatchObject({ t: "sync", build: "test", day: { date: today(), since: null } });
    expect(Math.abs(hello.serverTime - Date.now() / 1000)).toBeLessThan(5);
    s.ws.close();
  });

  it("sends a page only the part of today it lacks", async () => {
    const after = Math.floor(Date.now() / 1000) - 60;
    const s = await openSocket(`?v=3&date=${today()}&after=${after}`);
    expect((await s.next()).day).toMatchObject({ since: after });
    s.ws.close();
  });

  it("refuses pages of the old protocol and of other sites", async () => {
    expect((await upgrade("")).status).toBe(426);
    expect((await upgrade("?v=3", "https://elsewhere.test")).status).toBe(403);
    expect((await call("/api/live?v=3")).status).toBe(426);
  });

  it("answers a second resync within 10 s with the status only", async () => {
    const s = await openSocket();
    await s.next();
    const ask = JSON.stringify({ t: "resync", date: today(), after: null });
    s.ws.send(ask);
    expect((await s.next()).day).toBeUndefined();
    s.ws.close();
  });

  it("closes a socket that floods the station", async () => {
    const s = await openSocket();
    await s.next();
    for (let i = 0; i <= MESSAGES_PER_MINUTE; i++) s.ws.send("hello?");
    expect(await s.closed).toBe(1008);
  });

  it("pushes new samples to open pages after a collection", async () => {
    const s = await openSocket();
    await s.next();
    expect(await runDurableObjectAlarm(stationStub())).toBe(true);
    const sync = await s.next();
    expect(sync.status.reading?.soc).toBeGreaterThan(0);
    expect(decodeSamples(sync.day!.samples).length).toBeGreaterThan(0);
    s.ws.close();
  });
});

describe("LiveHub limits", () => {
  it("turns a page away when MAX_SOCKETS are open", () => {
    const ctx = { getWebSockets: () => Array.from({ length: MAX_SOCKETS }), acceptWebSocket: () => {} } as unknown as DurableObjectState;
    const hub = new LiveHub(ctx, {} as StationView, () => 0);
    const res = hub.accept(new Request(`${ORIGIN}/api/live?v=3`, { headers: { Upgrade: "websocket" } }));
    expect(res.status).toBe(503);
    expect(res.headers.get("Retry-After")).toBe("60");
  });
});
