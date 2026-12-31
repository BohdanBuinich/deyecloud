/* The station object: one per Deye station. It owns the station's SQLite storage,
   collects from its alarm, serves the HTTP API and keeps the dashboards'
   sockets. Storage calls are synchronous, so a request never sees half a collection;
   while a collection awaits Deye, requests do run in between. */
import { DurableObject } from "cloudflare:workers";
import { CLOSE, PING, PONG } from "../../shared/contract";
import { unixNow } from "../../shared/durations";
import { Deye } from "../deye/client";
import type { Env } from "../env";
import { telegram } from "../telegram/api";
import { Collector } from "./collection/collector";
import { deyeConfig, stationId, stationZone } from "./config";
import { LiveHub } from "./live/hub";
import { StationView } from "./live/view";
import { buildApp } from "./http/app";
import { migrate } from "./storage/schema";
import { fromStorage, type Sql } from "./storage/sql";

/** How soon collection starts when no alarm is set. */
const START_MS = 1000;

export class Station extends DurableObject<Env> {
  private readonly sql: Sql;
  private readonly deye: Deye;
  private readonly collector: Collector;
  private readonly hub: LiveHub;
  private readonly app: ReturnType<typeof buildApp>;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql = fromStorage(ctx.storage);
    const zone = stationZone(env);
    const id = stationId(env);
    if (!id) throw new Error("DEYE_STATION_ID is not set");
    // Heartbeats are answered by the runtime: they neither wake the object nor count as requests.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING, PONG));
    void ctx.blockConcurrencyWhile(async () => {
      migrate(this.sql, { id, zone }, unixNow());
      await this.ensureAlarm();
    });
    const view = new StationView(this.sql, env, zone);
    this.hub = new LiveHub(ctx, view, unixNow);
    this.deye = new Deye(deyeConfig(env), this.sql);
    const parts = {
      sql: this.sql,
      env,
      zone,
      now: unixNow,
      deye: this.deye,
      telegram: env.TELEGRAM_BUILDING_BOT_TOKEN ? telegram(env.TELEGRAM_BUILDING_BOT_TOKEN) : null,
    };
    this.collector = new Collector({ ...parts, live: this.hub });
    this.app = buildApp({ ...parts, view, hub: this.hub });
  }

  override fetch(request: Request): Promise<Response> | Response {
    return this.app.fetch(request);
  }

  override async alarm(): Promise<void> {
    const before = this.sql.usage(),
      asked = this.deye.requests,
      started = Date.now();
    const outcome = await this.collector.run((at) => void this.ctx.storage.setAlarm(at * 1000));
    const after = this.sql.usage();
    // One line per collection: what it found, requests to Deye against its monthly quota,
    // storage use against the Free plan's daily row limits, open pages, and wall time (Deye's latency, mostly).
    console.log(
      JSON.stringify({
        tick: {
          outcome,
          deyeRequests: this.deye.requests - asked,
          rowsRead: after.rowsRead - before.rowsRead,
          rowsWritten: after.rowsWritten - before.rowsWritten,
          bytes: after.bytes,
          sockets: this.ctx.getWebSockets().length,
          ms: Date.now() - started,
        },
      }),
    );
  }

  /** Starts collection when no alarm is set: at the object's start, and from the Worker's cron
   *  if the alarm was lost. */
  async ensureAlarm(): Promise<boolean> {
    if ((await this.ctx.storage.getAlarm()) != null) return false;
    await this.ctx.storage.setAlarm(Date.now() + START_MS);
    return true;
  }

  override webSocketMessage(ws: WebSocket, data: string | ArrayBuffer): void {
    this.hub.message(ws, data);
  }

  override webSocketClose(ws: WebSocket, code: number): void {
    try {
      ws.close(code === CLOSE.unspecified ? CLOSE.normal : code);
    } catch {
      /* already closed */
    }
  }
}
