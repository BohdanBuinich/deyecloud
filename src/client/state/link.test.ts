import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dayPatch, PING, PONG, type Day, type Holding, type Status, type Sync } from "../../shared/contract";
import type { Sample } from "../../shared/power";
import { ServerClock } from "./clock";
import { StationLink, type LinkDeps, type Saved, type SocketEvents, type SocketLike } from "./link";

const T = 1_797_789_000;
const BUILD = "b1";
const status = (soc: number, observedAt = T): Status => ({
  reading: { observedAt, soc, battPower: 500, usePower: 900, gridPower: 0, gridV: 0 },
  power: { at: observedAt, on: false, since: T - 3600, sinceSoc: 90, avgBattW: 500, highBattW: null, fault: false, alerts: 0 },
  battery: { capKwh: 60, cutoffSoc: 10, cutoffFrom: "default" }, lowSoc: 20, station: { name: null, address: null },
});
const sample = (ts: number, soc = 80): Sample => ({ ts, use_power: 900, grid_power: 0, batt_power: 500, soc, grid_v: 0 });
const day = (...ts: number[]): Day => ({ date: "2026-12-20", points: ts.map((t) => sample(t)), grid: [], totals: null });
const sync = (s: Status, d?: { day: Day; since: number | null }, build = BUILD): Sync =>
  ({ t: "sync", build, serverTime: T + 30, status: s, ...(d && { day: dayPatch(d.day, d.since) }) });

class FakeSocket implements SocketLike {
  readyState = 1;
  sent: string[] = [];
  constructor(readonly holding: Holding, readonly on: SocketEvents) {}
  send(data: string) { this.sent.push(data); }
  close() { this.readyState = 3; }
  receive(msg: unknown) { this.on.message(typeof msg === "string" ? msg : JSON.stringify(msg)); }
  drop(code = 1006) { this.readyState = 3; this.on.close(code); }
}

function setup(saved: Saved | null = null, fetchSync: LinkDeps["fetchSync"] = () => Promise.reject(new Error("offline"))) {
  const sockets: FakeSocket[] = [];
  const events: Record<string, unknown>[] = [];
  const deps = {
    openSocket: (holding: Holding, on: SocketEvents) => { const ws = new FakeSocket(holding, on); sockets.push(ws); return ws; },
    fetchSync: vi.fn<LinkDeps["fetchSync"]>(fetchSync),
    load: () => saved,
    save: vi.fn<LinkDeps["save"]>(),
    build: BUILD,
    onSkew: vi.fn<LinkDeps["onSkew"]>(),
    report: (e: Record<string, unknown>) => { events.push(e); },
    clock: new ServerClock(),
    elapsedNow: () => 0,
  } satisfies LinkDeps;
  const link = new StationLink(deps);
  link.start();
  return { link, deps, sockets, events, last: () => sockets.at(-1)! };
}

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime((T - 600) * 1000); });
afterEach(() => { vi.useRealTimers(); });

describe("StationLink: first data", () => {
  it("shows saved data at once, then the station's", () => {
    const { link, last } = setup({ status: status(50), day: day(T - 180) });
    expect(link.status.value?.reading?.soc).toBe(50);
    last().receive(sync(status(60)));
    expect(link.status.value?.reading?.soc).toBe(60);
    expect(link.conn.value).toBe("live");
  });

  it("names the day and newest sample it holds when it connects", () => {
    const { last } = setup({ status: status(50), day: day(T - 360, T - 180) });
    expect(last().holding).toEqual({ date: "2026-12-20", after: T - 180 });
  });

  it("follows the station's clock and saves what it received", () => {
    const { deps, last } = setup();
    last().receive(sync(status(60), { day: day(T), since: null }));
    expect(deps.clock.now()).toBe(T + 30); // the phone runs 10 minutes slow
    expect(deps.save).toHaveBeenLastCalledWith({ status: status(60), day: day(T) });
  });

  it("tells the updater when the station runs another build", () => {
    const { deps, last } = setup();
    last().receive(sync(status(60), undefined, "b2"));
    expect(deps.onSkew).toHaveBeenCalledWith("b2");
  });

  it("tells the updater about another build even when it cannot read that build's messages", () => {
    const { link, deps, last } = setup({ status: status(50), day: null });
    last().receive(sync(status(60)));
    last().receive({ t: "sync", build: "b2", something: "new" });
    expect(deps.onSkew).toHaveBeenCalledWith("b2");
    expect(link.conn.value).toBe("outdated");
    expect(link.status.value?.reading?.soc).toBe(60);
  });

  it("does not call a station it cannot read unreachable", async () => {
    const { link, last } = setup(null, () => Promise.resolve({ t: "sync", build: "b2", something: "new" }));
    last().drop();
    await vi.advanceTimersByTimeAsync(0);
    expect(link.conn.value).toBe("outdated");
  });

  it("ignores and reports a message that does not match the contract", () => {
    const { link, events, last } = setup();
    last().receive({ t: "sync", build: BUILD, serverTime: "soon", status: status(60) });
    expect(link.status.value).toBeNull();
    expect(link.conn.value).toBe("connecting");
    expect(events).toContainEqual({ k: "invalid", via: "ws", path: "serverTime" });
  });
});

describe("StationLink: the day", () => {
  it("appends new samples from a sync", () => {
    const { link, last } = setup({ status: status(50), day: day(T, T + 180) });
    last().receive(sync(status(60), { day: day(T, T + 180, T + 360), since: T + 180 }));
    expect(link.day.value?.points.map((s) => s.ts)).toEqual([T, T + 180, T + 360]);
  });

  it("asks for what it missed when a sync starts after its newest sample", () => {
    const { link, last } = setup({ status: status(50), day: day(T) });
    last().receive(sync(status(60), { day: day(T, T + 180, T + 360), since: T + 180 }));
    expect(link.day.value?.points.map((s) => s.ts)).toEqual([T]);
    expect(JSON.parse(last().sent.at(-1)!)).toEqual({ t: "resync", date: "2026-12-20", after: T });
  });
});

describe("StationLink: failures", () => {
  it("fetches over HTTP and retries after 1, 2 and 4 s when the socket brings nothing", async () => {
    const { deps, sockets } = setup();
    await vi.advanceTimersByTimeAsync(5000);
    expect(deps.fetchSync).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(sockets).toHaveLength(2);
    sockets[1].drop();
    await vi.advanceTimersByTimeAsync(2000);
    expect(sockets).toHaveLength(3);
    sockets[2].drop();
    await vi.advanceTimersByTimeAsync(3999);
    expect(sockets).toHaveLength(3);
  });

  it("polls every minute after three failed sockets and tries the socket every 5 minutes", async () => {
    const { link, deps, sockets, events } = setup(null, () => Promise.resolve(sync(status(70))));
    for (let i = 0; i < 3; i++) { sockets.at(-1)!.drop(); await vi.advanceTimersByTimeAsync(4000); }
    expect(events).toContainEqual(expect.objectContaining({ k: "mode", mode: "polling" }));
    expect(link.conn.value).toBe("polling");
    const calls = deps.fetchSync.mock.calls.length;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(deps.fetchSync.mock.calls.length).toBe(calls + 1);
    const opened = sockets.length;
    await vi.advanceTimersByTimeAsync(240_000);
    expect(sockets.length).toBe(opened + 1);
    sockets.at(-1)!.receive(sync(status(71)));
    expect(link.conn.value).toBe("live");
    expect(events).toContainEqual(expect.objectContaining({ k: "mode", mode: "live" }));
  });

  it("reconnects quietly a second after a live socket drops", async () => {
    const { link, sockets, last } = setup();
    last().receive(sync(status(60)));
    last().drop();
    expect(link.conn.value).toBe("connecting");
    await vi.advanceTimersByTimeAsync(1000);
    expect(sockets).toHaveLength(2);
  });

  it("drops a socket that does not answer a ping within 8 s", async () => {
    const { sockets, last } = setup();
    last().receive(sync(status(60)));
    await vi.advanceTimersByTimeAsync(25_000);
    expect(last().sent).toContain(PING);
    await vi.advanceTimersByTimeAsync(8000);
    expect(sockets[0].readyState).toBe(3);
  });

  it("pings at once when the device goes offline, and drops a silent socket 8 s later", async () => {
    const { link, sockets, last } = setup();
    last().receive(sync(status(60)));
    await vi.advanceTimersByTimeAsync(24_000);
    link.check();
    expect(last().sent).toEqual([PING]);
    await vi.advanceTimersByTimeAsync(4000);
    link.check();
    expect(last().sent).toEqual([PING]);
    await vi.advanceTimersByTimeAsync(4000);
    expect(sockets[0].readyState).toBe(3);
  });

  it("keeps a socket that answers its pings", async () => {
    const { sockets, last } = setup();
    last().receive(sync(status(60)));
    await vi.advanceTimersByTimeAsync(25_000);
    last().receive(PONG);
    await vi.advanceTimersByTimeAsync(8000);
    expect(sockets).toHaveLength(1);
    expect(sockets[0].readyState).toBe(1);
  });

  it("asks for a whole day over HTTP when the partial answer cannot be applied", async () => {
    const answers = [sync(status(70), { day: day(T + 360), since: T + 360 }), sync(status(70), { day: day(T, T + 180, T + 360), since: null })];
    const { link, deps, last } = setup({ status: status(50), day: day(T) }, () => Promise.resolve(answers.shift()));
    last().drop();
    await vi.advanceTimersByTimeAsync(0);
    expect(deps.fetchSync.mock.calls.map(([h]) => h)).toEqual([{ date: "2026-12-20", after: T }, { date: null, after: null }]);
    expect(link.day.value?.points).toHaveLength(3);
  });
});

describe("StationLink: visibility and refresh", () => {
  it("closes the socket after a minute hidden and reconnects when shown", async () => {
    const { sockets, link, last } = setup();
    last().receive(sync(status(60)));
    link.hide();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(sockets[0].readyState).toBe(3);
    link.show();
    expect(sockets).toHaveLength(2);
  });

  it("pings and asks for news when shown with a live socket", () => {
    const { link, last } = setup({ status: status(50), day: day(T) });
    last().receive(sync(status(60)));
    link.hide();
    link.show();
    expect(last().sent.slice(-2)).toEqual([PING, JSON.stringify({ t: "resync", date: "2026-12-20", after: T })]);
  });

  it("refreshes over the socket: new when a newer reading arrives", async () => {
    const { link, last } = setup();
    last().receive(sync(status(60)));
    const result = link.refresh();
    last().receive(sync(status(61, T + 180)));
    await expect(result).resolves.toBe("new");
  });

  it("refreshes over the socket: same when the reading did not change, failed on silence", async () => {
    const { link, last } = setup();
    last().receive(sync(status(60)));
    const same = link.refresh();
    last().receive(sync(status(60)));
    await expect(same).resolves.toBe("same");
    const silent = link.refresh();
    await vi.advanceTimersByTimeAsync(8000);
    await expect(silent).resolves.toBe("failed");
  });

  it("refreshes over HTTP without a live socket", async () => {
    const { link } = setup(null, () => Promise.resolve(sync(status(60))));
    await expect(link.refresh()).resolves.toBe("new");
    expect(link.conn.value).toBe("polling");
  });
});
