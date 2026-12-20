import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Day, Status } from "../../api/endpoints";
import { PING, PONG, RESYNC } from "../../../shared/liveProtocol";
import { StationLink, type LinkDeps, type SocketEvents, type SocketLike } from "../link";

const status = (soc: number, observedAt = 1000): Status => ({ serverTime: 0,
  reading: { observedAt, soc, socKnown: true, battPower: 0, usePower: 0 }, power: null,
  battery: { capKwh: null, floorSoc: null }, lowSoc: 20, station: { name: null, address: null },
});
const day = (date = "2026-12-20"): Day => ({ date, points: [], grid: [], totals: null });

class FakeSocket implements SocketLike {
  readyState = 0;
  sent: string[] = [];
  closedByClient = false;
  /** Answer pings the way the station's auto-response does. */
  pongs = false;
  constructor(private readonly on: SocketEvents) {}
  send(data: string) { this.sent.push(data); if (this.pongs && data === PING) this.push(PONG); }
  close() { this.closedByClient = true; this.readyState = 3; this.on.close(1000); }
  push(msg: unknown) { this.readyState = 1; this.on.message(typeof msg === "string" ? msg : JSON.stringify(msg)); }
  snapshot(soc = 60, build = "b1") { this.push({ type: "snapshot", build, status: status(soc), day: day() }); }
  drop(code = 1006) { this.readyState = 3; this.on.close(code); }
}

function setup(over: Partial<LinkDeps> = {}) {
  const sockets: FakeSocket[] = [];
  const reports: Record<string, unknown>[] = [];
  const saved: unknown[] = [];
  const http = { calls: 0, answer: null as null | { status: Status; day: Day } };
  const deps: LinkDeps = {
    openSocket: (on) => { const s = new FakeSocket(on); sockets.push(s); return s; },
    fetchStatus: async () => { http.calls++; if (!http.answer) throw new Error("down"); return http.answer; },
    load: () => null,
    save: (s) => { saved.push(s); },
    build: "b1",
    onSkew: vi.fn(),
    report: (e) => { reports.push(e); },
    now: () => Date.now(),
    ...over,
  };
  const link = new StationLink(deps);
  const last = () => sockets[sockets.length - 1];
  return { link, deps, sockets, last, reports, saved, http };
}

const flush = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe("StationLink: first data", () => {
  it("shows the cached snapshot at once, then the server's", async () => {
    const { link, last, saved, reports } = setup({ load: () => ({ status: status(40), day: day() }) });
    link.start();
    expect(link.getState()).toMatchObject({ conn: "connecting", source: "cache", status: { reading: { soc: 40 } } });
    await vi.advanceTimersByTimeAsync(300);
    last().snapshot(60);
    expect(link.getState()).toMatchObject({ conn: "live", source: "server", status: { reading: { soc: 60 } } });
    expect(saved).toEqual([{ status: status(60), day: day() }]);
    expect(reports).toContainEqual(expect.objectContaining({ k: "first", via: "ws", cached: true, t: 300 }));
  });

  it("falls back to HTTP when the socket brings no snapshot within 5 s, and tries the socket again", async () => {
    const { link, sockets, http } = setup();
    http.answer = { status: status(70), day: day() };
    link.start();
    await vi.advanceTimersByTimeAsync(4999);
    expect(http.calls).toBe(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(sockets[0].closedByClient).toBe(true);
    expect(http.calls).toBe(1);
    expect(link.getState()).toMatchObject({ conn: "polling", source: "server", status: { reading: { soc: 70 } } });
    await vi.advanceTimersByTimeAsync(1000);
    expect(sockets).toHaveLength(2);
  });

  it("is offline when neither the socket nor HTTP answers, and keeps the cached data", async () => {
    const { link, last } = setup({ load: () => ({ status: status(40), day: null }) });
    link.start();
    last().drop();
    await flush();
    expect(link.getState()).toMatchObject({ conn: "offline", source: "cache", status: { reading: { soc: 40 } } });
  });

  it("asks the page to update when the server runs another build", () => {
    const { link, last, deps } = setup();
    link.start();
    last().snapshot(60, "b2");
    expect(deps.onSkew).toHaveBeenCalledWith("b2");
  });
});

describe("StationLink: staying connected", () => {
  it("polls over HTTP after three failed sockets and goes back to the socket when it works", async () => {
    const { link, last, sockets, http, reports } = setup();
    http.answer = { status: status(70), day: day() };
    link.start();
    last().drop();
    await vi.advanceTimersByTimeAsync(1000);
    last().drop();
    await vi.advanceTimersByTimeAsync(2000);
    last().drop();
    await flush();
    expect(reports).toContainEqual(expect.objectContaining({ k: "mode", mode: "polling" }));
    const before = http.calls;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(http.calls).toBe(before + 1);
    expect(sockets).toHaveLength(3);
    await vi.advanceTimersByTimeAsync(240_000);
    expect(sockets).toHaveLength(4);
    last().pongs = true;
    last().snapshot(80);
    expect(link.getState().conn).toBe("live");
    const after = http.calls;
    await vi.advanceTimersByTimeAsync(120_000);
    expect(http.calls).toBe(after);
  });

  it("closes a socket that misses a heartbeat, and keeps one that answers", async () => {
    const { link, last, sockets } = setup();
    link.start();
    last().snapshot();
    await vi.advanceTimersByTimeAsync(25_000);
    expect(last().sent).toEqual([PING]);
    last().push(PONG);
    await vi.advanceTimersByTimeAsync(8_000);
    expect(sockets[0].closedByClient).toBe(false);
    await vi.advanceTimersByTimeAsync(17_000 + 8_000);
    expect(sockets[0].closedByClient).toBe(true);
    await vi.advanceTimersByTimeAsync(1000);
    expect(sockets).toHaveLength(2);
  });

  it("reconnects a dropped live socket without looking offline or polling", async () => {
    const { link, last, sockets, http } = setup();
    link.start();
    last().snapshot();
    last().drop(1001);
    expect(link.getState().conn).toBe("connecting");
    await vi.advanceTimersByTimeAsync(1000);
    expect(sockets).toHaveLength(2);
    expect(http.calls).toBe(0);
  });

  it("closes the socket after a minute hidden and reconnects when shown", async () => {
    const { link, last, sockets } = setup();
    link.start();
    last().snapshot();
    link.hide();
    await vi.advanceTimersByTimeAsync(59_000);
    expect(sockets[0].closedByClient).toBe(false);
    expect(sockets[0].sent).toEqual([]);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(sockets[0].closedByClient).toBe(true);
    await vi.advanceTimersByTimeAsync(600_000);
    expect(sockets).toHaveLength(1);
    link.show();
    expect(sockets).toHaveLength(2);
  });

  it("tries the socket at once when the page comes back while it waits to retry", async () => {
    const { link, last, sockets } = setup();
    link.start();
    for (const wait of [1000, 2000]) { last().drop(); await vi.advanceTimersByTimeAsync(wait); }
    last().drop();
    await flush();
    expect(sockets).toHaveLength(3);
    link.hide();
    await vi.advanceTimersByTimeAsync(10_000);
    link.show();
    expect(sockets).toHaveLength(4);
  });

  it("checks an open socket when the page comes back", () => {
    const { link, last } = setup();
    link.start();
    last().snapshot();
    link.hide();
    link.show();
    expect(last().sent).toEqual([PING, RESYNC]);
  });
});

describe("StationLink: refresh", () => {
  it("asks a live socket for a snapshot", async () => {
    const { link, last } = setup();
    link.start();
    last().snapshot(60);
    const r = link.refresh();
    expect(last().sent).toEqual([RESYNC]);
    last().push({ type: "snapshot", build: "b1", status: status(61, 2000), day: day() });
    await expect(r).resolves.toBe("new");
  });

  it("fetches over HTTP without a socket", async () => {
    const { link, last, http } = setup();
    link.start();
    last().drop();
    await flush();
    http.answer = { status: status(50), day: day() };
    await expect(link.refresh()).resolves.toBe("new");
    expect(link.getState().conn).toBe("polling");
  });
});
