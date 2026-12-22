/* The page's link to the station. It shows the data saved on this device at once, then
   keeps it current over the live socket, and over plain HTTP whenever the socket cannot.
   Either way the page says which day it holds and its newest sample, and gets only what
   it lacks.

   - The socket must bring a sync within 5 s. A socket that fails before one triggers an
     HTTP fetch and a retry after 1, 2, then 4 s; after three such failures in a row the
     page polls over HTTP every minute and tries the socket every 5 minutes.
   - A live socket is pinged every 25 s while the page is visible and dropped when nothing
     comes back within 8 s. The station answers pings without waking.
   - After a minute hidden the socket closes and polling stops; showing the page
     reconnects, or checks the open socket and asks for what it missed.

   Everything outside it is injected, so it is tested in Node with fake timers. */
import { batch, signal, type Signal } from "@preact/signals";
import * as v from "valibot";
import { applyPatch, PING, PONG, Sync, type Day, type Holding, type Resync, type Status } from "../../shared/contract";
import type { ReportEvent } from "../app/report";
import type { ServerClock } from "./clock";

/** What the page knows about reaching the station. checking: it has not answered since the
 *  page opened, or came back after a while in the background · ok: it answered · lost: the
 *  last try failed. A dropped socket alone changes nothing: the next try tells. */
export type Contact = "checking" | "ok" | "lost";
export type RefreshResult = "new" | "same" | "failed";
export interface Saved { status: Status; day: Day | null }

export interface SocketLike {
  readonly readyState: number;
  send(data: string): void;
  close(code?: number): void;
}
export interface SocketEvents { message(data: unknown): void; close(code: number): void }

export interface LinkDeps {
  openSocket(holding: Holding, on: SocketEvents): SocketLike;
  /** GET /api/status for what the page holds; the JSON answer, or a rejection. */
  fetchSync(holding: Holding): Promise<unknown>;
  load(): Saved | null;
  save(saved: Saved): void;
  /** Told the build every message names, also of messages this page cannot read. */
  onBuild(serverBuild: string): void;
  report(event: ReportEvent): void;
  clock: ServerClock;
  /** Milliseconds, for timing reports. */
  elapsedNow(): number;
}

const SYNC_WITHIN_MS = 5000, RETRY_MS = [1000, 2000, 4000], FAILS_TO_POLL = 3;
const POLL_MS = 60_000, SOCKET_WHILE_POLLING_MS = 300_000;
const PING_EVERY_MS = 25_000, PONG_WITHIN_MS = 8000, HIDDEN_CLOSE_MS = 60_000, REFRESH_WITHIN_MS = 8000;
const OPEN = 1;

const NamesBuild = v.object({ build: v.string() });

type Timer = "sync" | "retry" | "poll" | "ping" | "pong" | "hidden";

export class StationLink {
  readonly status: Signal<Status | null>;
  readonly day: Signal<Day | null>;
  readonly contact = signal<Contact>("checking");

  private socket: SocketLike | null = null;
  private socketLive = false;
  private fails = 0;
  private polling = false;
  /** When the page went to the background; null while it is shown. */
  private hiddenAt: number | null = null;
  private paused = false;
  private stopped = true;
  private fetching: Promise<boolean> | null = null;
  private startedAt = 0;
  private readonly hadCache: boolean;
  private reportedFirst = false;
  private waiters: ((ok: boolean) => void)[] = [];
  private readonly timers = new Map<Timer, ReturnType<typeof setTimeout>>();

  /** The saved data is there before the first paint. */
  constructor(private readonly deps: LinkDeps) {
    const saved = deps.load();
    this.hadCache = saved != null;
    this.status = signal(saved?.status ?? null);
    this.day = signal(saved?.day ?? null);
  }

  /** What the page holds of the station's day, for the station to send the rest. */
  holding(): Holding {
    const day = this.day.value;
    return { date: day?.date ?? null, after: day?.points.at(-1)?.ts ?? null };
  }

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    this.startedAt = this.deps.elapsedNow();
    this.connect();
  }

  stop(): void {
    this.stopped = true;
    for (const key of this.timers.keys()) this.clear(key);
    this.dropSocket();
  }

  /** The page went to the background. */
  hide(): void {
    this.hiddenAt = Date.now();
    this.clear("pong");
    this.clear("hidden");
    this.timers.set("hidden", setTimeout(() => {
      this.paused = true;
      this.clear("retry");
      this.clear("poll");
      this.dropSocket();
    }, HIDDEN_CLOSE_MS));
  }

  /** The page is visible again. A page that was never hidden has nothing to catch up on. */
  show(): void {
    if (this.hiddenAt == null) return;
    const away = Date.now() - this.hiddenAt;
    this.hiddenAt = null;
    this.clear("hidden");
    if (away >= HIDDEN_CLOSE_MS) {
      // What is on screen may be old by now, and a request from before says nothing about
      // the connection there is now.
      this.fetching = null;
      if (this.contact.value === "lost") void this.fetchHttp();
      this.contact.value = "checking";
    }
    const ws = this.socket;
    if (this.paused || !ws) {
      // Closed in the background, or waiting to retry: try now rather than after the wait.
      this.paused = false;
      void this.resumeNow();
      return;
    }
    if (this.socketLive && ws.readyState === OPEN) {
      this.ping(ws);
      this.askResync(ws);
    }
  }

  /** The device reports it lost the network: ping now, so a dead socket is noticed
   *  within 8 s rather than at the next heartbeat, up to 33 s later. */
  check(): void {
    const ws = this.socket;
    if (this.hiddenAt == null && ws && this.socketLive && ws.readyState === OPEN) this.ping(ws);
  }

  /** The network came back, or the person asked: try now rather than after the wait. */
  async retryNow(): Promise<void> {
    if (!this.stopped && !this.paused) await this.resumeNow();
  }

  /** Asks for news now; tells whether a newer reading arrived. */
  refresh(): Promise<RefreshResult> {
    const before = this.status.value?.reading?.observedAt;
    const result = (ok: boolean): RefreshResult => !ok ? "failed" : this.status.value?.reading?.observedAt !== before ? "new" : "same";
    const ws = this.socket;
    if (!ws || !this.socketLive || ws.readyState !== OPEN) return this.fetchHttp().then(result);
    return new Promise((resolve) => {
      let done = false;
      const timer = setTimeout(() => finish(false), REFRESH_WITHIN_MS);
      const finish = (ok: boolean) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve(result(ok));
      };
      this.waiters.push(finish);
      this.askResync(ws);
    });
  }

  private async resumeNow() {
    this.clear("retry");
    if (!this.socket) this.connect();
    if (this.polling) this.schedulePoll();
    if (this.polling || this.contact.value === "lost") await this.fetchHttp();
  }

  private connect() {
    this.clear("retry");
    if (this.stopped || this.paused || this.socket) return;
    const ws: SocketLike = this.deps.openSocket(this.holding(), {
      message: (data) => this.message(ws, data),
      close: (code) => this.failed(ws, code),
    });
    this.socket = ws;
    this.socketLive = false;
    this.timers.set("sync", setTimeout(() => this.failed(ws, 0), SYNC_WITHIN_MS));
  }

  private askResync(ws: SocketLike) {
    ws.send(JSON.stringify({ t: "resync", ...this.holding() } satisfies Resync));
  }

  private message(ws: SocketLike, data: unknown) {
    if (ws !== this.socket) return;
    this.clear("pong");
    if (data === PONG) return;
    let json: unknown;
    try { json = JSON.parse(String(data)); } catch { return; }
    const out = this.receive(json, "ws");
    if (out === "invalid") return;
    if (!this.socketLive) {
      this.clear("sync");
      this.becameLive(ws);
    }
    this.contact.value = "ok";
    if (out === "resync") this.askResync(ws);
    this.settle(true);
  }

  /** Applies a sync from the station; "resync" when the page missed samples. */
  private receive(json: unknown, via: "ws" | "http"): "ok" | "resync" | "invalid" {
    if (v.is(NamesBuild, json)) this.deps.onBuild(json.build);
    const parsed = v.safeParse(Sync, json);
    if (!parsed.success) {
      this.deps.report({ k: "invalid", via, path: parsed.issues[0]?.path?.map((p) => String(p.key)).join(".") ?? "" });
      return "invalid";
    }
    const msg = parsed.output;
    this.deps.clock.observe(msg.serverTime);
    const next = msg.day ? applyPatch(this.day.value, msg.day) : this.day.value;
    batch(() => {
      this.status.value = msg.status;
      if (next !== "resync") this.day.value = next;
    });
    this.deps.save({ status: msg.status, day: this.day.value });
    if (!this.reportedFirst) {
      this.reportedFirst = true;
      this.deps.report({ k: "first", t: this.elapsed(), via, cached: this.hadCache });
    }
    return next === "resync" ? "resync" : "ok";
  }

  private becameLive(ws: SocketLike) {
    this.socketLive = true;
    this.fails = 0;
    if (this.polling) {
      this.polling = false;
      this.clear("poll");
      this.deps.report({ k: "mode", mode: "live", t: this.elapsed() });
    }
    this.clear("ping");
    this.timers.set("ping", setInterval(() => { if (this.hiddenAt == null) this.ping(ws); }, PING_EVERY_MS));
  }

  private ping(ws: SocketLike) {
    // Offline, visibility and the heartbeat can all request a ping for the same socket.
    if (this.timers.has("pong")) return;
    this.timers.set("pong", setTimeout(() => this.failed(ws, 4000), PONG_WITHIN_MS));
    ws.send(PING);
  }

  /** The socket closed, timed out or missed a heartbeat. */
  private failed(ws: SocketLike, code: number) {
    if (ws !== this.socket) return;
    const wasLive = this.socketLive;
    this.dropSocket();
    if (this.stopped || this.paused) return;
    this.fails = wasLive ? 0 : this.fails + 1;
    this.deps.report({ k: "ws", t: this.elapsed(), code, n: this.fails, live: wasLive });
    if (wasLive) {
      // A drop after a healthy session (a deploy, a network switch): reconnect quietly.
      this.timers.set("retry", setTimeout(() => this.connect(), RETRY_MS[0]));
      return;
    }
    if (this.polling) {
      this.timers.set("retry", setTimeout(() => this.connect(), SOCKET_WHILE_POLLING_MS));
      return;
    }
    void this.fetchHttp();
    if (this.fails >= FAILS_TO_POLL) {
      this.polling = true;
      this.deps.report({ k: "mode", mode: "polling", t: this.elapsed() });
      this.schedulePoll();
      this.timers.set("retry", setTimeout(() => this.connect(), SOCKET_WHILE_POLLING_MS));
      return;
    }
    this.timers.set("retry", setTimeout(() => this.connect(), RETRY_MS[this.fails - 1]));
  }

  private dropSocket() {
    const ws = this.socket;
    this.socket = null;
    this.socketLive = false;
    for (const key of ["sync", "ping", "pong"] as const) this.clear(key);
    this.settle(false);
    if (ws && ws.readyState <= OPEN) {
      try { ws.close(1000); } catch { /* already closing */ }
    }
  }

  private schedulePoll() {
    this.clear("poll");
    this.timers.set("poll", setInterval(() => { if (!this.paused) void this.fetchHttp(); }, POLL_MS));
  }

  /** One HTTP sync (a second, whole one when the first could not be applied); resolves
   *  whether the station answered. */
  private fetchHttp(): Promise<boolean> {
    if (this.fetching) return this.fetching;
    const once = async (holding: Holding) => {
      const out = this.receive(await this.deps.fetchSync(holding), "http");
      if (out === "invalid") throw new Error("invalid answer");
      return out;
    };
    const mine: Promise<boolean> = once(this.holding())
      .then((out) => (out === "resync" ? once({ date: null, after: null }) : out))
      .then(() => true, () => false)
      .then((ok) => {
        if (this.fetching !== mine) return ok;
        this.fetching = null;
        if (!this.socketLive && !this.stopped) this.contact.value = ok ? "ok" : "lost";
        return ok;
      });
    this.fetching = mine;
    return mine;
  }

  private settle(ok: boolean) {
    for (const waiter of this.waiters.splice(0)) waiter(ok);
  }

  private elapsed() { return Math.round(this.deps.elapsedNow() - this.startedAt); }

  private clear(key: Timer) {
    const t = this.timers.get(key);
    clearTimeout(t);
    clearInterval(t);
    this.timers.delete(key);
  }
}
