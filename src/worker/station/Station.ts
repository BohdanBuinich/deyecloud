/* The station object: one per Deye station. It owns the station's SQLite storage,
   collects every minute from its alarm, serves the HTTP API and keeps dashboards'
   WebSockets. Input gates serialise requests and the alarm, so nothing here locks. */
import { DurableObject } from "cloudflare:workers";
import { Deye } from "../deye/client";
import { telegram } from "../telegram/api";
import type { Env } from "../env";
import { deyeConfig, stationId, stationZone } from "./config";
import { snapshotMessage, type LiveHub, type LiveMessage } from "./live";
import { buildApp } from "./routes";
import { migrate } from "./schema";
import { fromStorage, type Sql } from "./sql";
import { collectNow, runTick, type TickDeps } from "./tick";
import { PING, PONG, RESYNC } from "../../shared/liveProtocol";

const now = () => Math.floor(Date.now() / 1000);

export class Station extends DurableObject<Env> {
  private readonly sql: Sql;
  private readonly zone: string;
  private readonly deps: Omit<TickDeps, "rearm">;
  private readonly app: ReturnType<typeof buildApp>;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql = fromStorage(ctx.storage);
    this.zone = stationZone(env);
    const id = stationId(env);
    if (!id) throw new Error("DEYE_STATION_ID is not set");
    // Heartbeats are answered by the runtime: they neither wake the object nor count as requests.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING, PONG));
    ctx.blockConcurrencyWhile(async () => {
      migrate(this.sql, { id, zone: this.zone }, now());
      if (await ctx.storage.getAlarm() == null) await ctx.storage.setAlarm(Date.now() + 1000);
    });
    const hub: LiveHub = {
      accept: (request) => this.accept(request),
      broadcast: (message) => this.broadcast(message),
    };
    this.deps = {
      sql: this.sql, env, zone: this.zone, now, hub,
      deye: new Deye(deyeConfig(env), this.sql),
      telegram: env.TELEGRAM_BUILDING_BOT_TOKEN ? telegram(env.TELEGRAM_BUILDING_BOT_TOKEN) : null,
    };
    this.app = buildApp({ ...this.deps, collectNow: () => collectNow(this.deps) });
  }

  override fetch(request: Request): Promise<Response> | Response {
    return this.app.fetch(request);
  }

  override async alarm(): Promise<void> {
    const before = this.sql.usage();
    await runTick({ ...this.deps, rearm: (at) => void this.ctx.storage.setAlarm(at * 1000) });
    const after = this.sql.usage();
    // Storage use per collection, for checking the Free plan's daily row limits in the logs.
    console.log(JSON.stringify({ tick: { rowsRead: after.rowsRead - before.rowsRead, rowsWritten: after.rowsWritten - before.rowsWritten, bytes: after.bytes } }));
  }

  /** The Worker's cron calls this; it restarts collection if the alarm was lost. */
  async ensureAlarm(): Promise<boolean> {
    if (await this.ctx.storage.getAlarm() != null) return false;
    await this.ctx.storage.setAlarm(Date.now() + 1000);
    return true;
  }

  private accept(request: Request): Response {
    void request;
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    server.send(JSON.stringify(snapshotMessage(this.sql, this.env, this.zone, now())));
    return new Response(null, { status: 101, webSocket: client });
  }

  private broadcast(message: LiveMessage) {
    const text = JSON.stringify(message);
    for (const ws of this.ctx.getWebSockets()) {
      try { ws.send(text); } catch { /* closed; the runtime removes it */ }
    }
  }

  override webSocketMessage(ws: WebSocket, data: string | ArrayBuffer): void {
    if (data === RESYNC) ws.send(JSON.stringify(snapshotMessage(this.sql, this.env, this.zone, now())));
  }

  override webSocketClose(ws: WebSocket, code: number): void {
    try { ws.close(code === 1005 ? 1000 : code); } catch { /* already closed */ }
  }
}
