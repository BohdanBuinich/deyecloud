/* The page's link to the station. It shows the last saved data at once, then keeps it
   current over the live socket, and over plain HTTP whenever the socket cannot.

   - The socket must bring a snapshot within 5 s. A socket that fails before one triggers
     an HTTP fetch and a retry after 1, 2, then 4 s; after three such failures in a row the
     page polls over HTTP every minute and tries the socket every 5 minutes.
   - A live socket is pinged every 25 s while the page is visible and dropped when nothing
     comes back within 8 s. The station answers pings without waking.
   - After a minute hidden the socket closes and polling stops; showing the page reconnects,
     or checks the open socket and asks for a fresh snapshot.

   Pure apart from the injected deps and the global timers, so it is tested in Node. */
import { serverClock } from "../state/clock";
import type { Day, LiveMessage, Status } from "../api/endpoints";
import { reduceLive } from "../domain/liveState";
import { PING, PONG, RESYNC } from "../../shared/liveProtocol";

export type Conn = "connecting" | "live" | "polling" | "offline";

export interface LinkState {
  status: Status | null;
  day: Day | null;
  /** live: socket healthy · polling: HTTP answered while the socket is down ·
   *  offline: the last attempt failed · connecting: no answer yet. */
  conn: Conn;
  /** Where the shown data came from: saved on this device, or this session's server. */
  source: "cache" | "server" | null;
}

export interface SocketLike {
  readonly readyState: number;
  send(data: string): void;
  close(code?: number): void;
}

export interface SocketEvents {
  message(data: unknown): void;
  close(code: number): void;
}

export interface Snapshot { status: Status; day: Day | null }
export type ClientEvent = { k: string } & Record<string, string | number | boolean>;

export interface LinkDeps {
  openSocket(on: SocketEvents): SocketLike;
  /** GET /api/status; rejects when it fails. */
  fetchStatus(): Promise<{ status: Status; day: Day }>;
  load(): Snapshot | null;
  save(snapshot: Snapshot): void;
  build: string;
  onSkew(serverBuild: string): void;
  report(event: ClientEvent): void;
  now(): number;
}

export type RefreshResult = "new" | "same" | "failed";

const SNAPSHOT_WITHIN_MS = 5000, RETRY_MS = [1000, 2000, 4000], FAILS_TO_POLL = 3;
const POLL_MS = 60_000, SOCKET_WHILE_POLLING_MS = 300_000;
const PING_EVERY_MS = 25_000, PONG_WITHIN_MS = 8000, HIDDEN_CLOSE_MS = 60_000, REFRESH_WITHIN_MS = 8000;
const OPEN = 1;

export class StationLink {
  private state: LinkState = { status: null, day: null, conn: "connecting", source: null };
  private readonly listeners = new Set<() => void>();
  private socket: SocketLike | null = null;
  private socketLive = false;
  private fails = 0;
  private polling = false;
  private hidden = false;
  private paused = false;
  private stopped = true;
  private fetching: Promise<boolean> | null = null;
  private startedAt = 0;
  private hadCache = false;
  private reportedFirst = false;
  private waiters: ((ok: boolean) => void)[] = [];
  private timers: Record<"snapshot" | "retry" | "poll" | "ping" | "pong" | "hidden", ReturnType<typeof setTimeout> | undefined> =
    { snapshot: undefined, retry: undefined, poll: undefined, ping: undefined, pong: undefined, hidden: undefined };

  constructor(private readonly deps: LinkDeps) {}

  getState = (): LinkState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    this.startedAt = this.deps.now();
    const cached = this.deps.load();
    if (cached) {
      this.hadCache = true;
      this.set({ status: cached.status, day: cached.day, source: "cache" });
    }
    this.connect();
  }

  stop(): void {
    this.stopped = true;
    for (const key of Object.keys(this.timers) as (keyof typeof this.timers)[]) this.clear(key);
    this.dropSocket();
  }

  /** The page went to the background. */
  hide(): void {
    this.hidden = true;
    this.clear("pong");
    this.clear("hidden");
    this.timers.hidden = setTimeout(() => {
      this.paused = true;
      this.clear("retry");
      this.clear("poll");
      this.dropSocket();
    }, HIDDEN_CLOSE_MS);
  }

  /** The page is visible again. */
  show(): void {
    this.hidden = false;
    this.clear("hidden");
    const ws = this.socket;
    if (this.paused || !ws) {
      // Closed in the background, or waiting to retry: try now rather than after the wait.
      this.paused = false;
      this.resumeNow();
      return;
    }
    if (this.socketLive && ws.readyState === OPEN) {
      this.ping(ws);
      ws.send(RESYNC);
    }
  }

  /** The network came back, or the person asked to try now. */
  retryNow(): void {
    if (this.stopped || this.paused) return;
    this.resumeNow();
  }

  refresh(): Promise<RefreshResult> {
    const before = this.state.status?.reading?.observedAt;
    const result = (ok: boolean): RefreshResult => !ok ? "failed" : this.state.status?.reading?.observedAt !== before ? "new" : "same";
    const ws = this.socket;
    if (!ws || !this.socketLive || ws.readyState !== OPEN) return this.fetchHttp().then(result);
    return new Promise((resolve) => {
      let done = false;
      const finish = (ok: boolean) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve(result(ok));
      };
      const timer = setTimeout(() => finish(false), REFRESH_WITHIN_MS);
      this.waiters.push(finish);
      ws.send(RESYNC);
    });
  }

  private resumeNow() {
    this.clear("retry");
    if (!this.socket) this.connect();
    if (this.polling || this.state.conn === "offline") void this.fetchHttp();
    if (this.polling) this.schedulePoll();
  }

  private connect() {
    this.clear("retry");
    if (this.stopped || this.paused || this.socket) return;
    const ws: SocketLike = this.deps.openSocket({
      message: (data) => this.message(ws, data),
      close: (code) => this.failed(ws, code),
    });
    this.socket = ws;
    this.socketLive = false;
    this.timers.snapshot = setTimeout(() => this.failed(ws, 0), SNAPSHOT_WITHIN_MS);
  }

  private message(ws: SocketLike, data: unknown) {
    if (ws !== this.socket) return;
    this.clear("pong");
    if (data === PONG) return;
    let msg: LiveMessage;
    try { msg = JSON.parse(String(data)) as LiveMessage; } catch { return; }
    if (msg.type === "snapshot") {
      this.clear("snapshot");
      if (msg.build !== this.deps.build) this.deps.onSkew(msg.build);
      if (!this.socketLive) this.becameLive(ws);
    }
    const out = reduceLive({ status: this.state.status, day: this.state.day }, msg);
    this.received(out.state.status, out.state.day, "ws");
    if (out.resync) ws.send(RESYNC);
    if (msg.type !== "tick") this.settle(true);
  }

  private becameLive(ws: SocketLike) {
    this.socketLive = true;
    this.fails = 0;
    if (this.polling) {
      this.polling = false;
      this.clear("poll");
      this.deps.report({ k: "mode", mode: "live", t: this.elapsed() });
    }
    this.set({ conn: "live" });
    this.clear("ping");
    this.timers.ping = setInterval(() => { if (!this.hidden) this.ping(ws); }, PING_EVERY_MS);
  }

  private ping(ws: SocketLike) {
    this.clear("pong");
    this.timers.pong = setTimeout(() => this.failed(ws, 4000), PONG_WITHIN_MS);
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
      this.set({ conn: "connecting" });
      this.timers.retry = setTimeout(() => this.connect(), RETRY_MS[0]);
      return;
    }
    if (this.polling) {
      this.timers.retry = setTimeout(() => this.connect(), SOCKET_WHILE_POLLING_MS);
      return;
    }
    void this.fetchHttp();
    if (this.fails >= FAILS_TO_POLL) {
      this.polling = true;
      this.deps.report({ k: "mode", mode: "polling", t: this.elapsed() });
      this.schedulePoll();
      this.timers.retry = setTimeout(() => this.connect(), SOCKET_WHILE_POLLING_MS);
      return;
    }
    this.timers.retry = setTimeout(() => this.connect(), RETRY_MS[this.fails - 1]);
  }

  private dropSocket() {
    const ws = this.socket;
    this.socket = null;
    this.socketLive = false;
    this.clear("snapshot");
    this.clear("ping");
    this.clear("pong");
    this.settle(false);
    if (ws && ws.readyState <= OPEN) {
      try { ws.close(1000); } catch { /* already closing */ }
    }
  }

  private schedulePoll() {
    this.clear("poll");
    this.timers.poll = setInterval(() => { if (!this.paused) void this.fetchHttp(); }, POLL_MS);
  }

  /** One HTTP status fetch; resolves whether it answered. */
  private fetchHttp(): Promise<boolean> {
    this.fetching ??= this.deps.fetchStatus().then(
      ({ status, day }) => {
        if (!this.socketLive && !this.stopped) {
          this.received(status, day, "http");
          this.set({ conn: "polling" });
        }
        return true;
      },
      () => {
        if (!this.socketLive && !this.stopped) this.set({ conn: "offline" });
        return false;
      },
    ).finally(() => { this.fetching = null; });
    return this.fetching;
  }

  private received(status: Status | null, day: Day | null, via: "ws" | "http") {
    if (status) serverClock.observe(status.serverTime);
    this.set({ status, day, source: "server" });
    if (status) this.deps.save({ status, day });
    if (!this.reportedFirst) {
      this.reportedFirst = true;
      this.deps.report({ k: "first", t: this.elapsed(), via, cached: this.hadCache });
    }
  }

  private settle(ok: boolean) {
    for (const waiter of this.waiters.splice(0)) waiter(ok);
  }

  private elapsed() { return Math.round(this.deps.now() - this.startedAt); }

  private clear(key: keyof typeof this.timers) {
    clearTimeout(this.timers[key]);
    clearInterval(this.timers[key]);
    this.timers[key] = undefined;
  }

  private set(patch: Partial<LinkState>) {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener();
  }
}
