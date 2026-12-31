/* The open dashboards. Sockets hibernate between messages; each one's attachment keeps
   its rate state.

   - Only pages of this site may connect (the Origin check), at most MAX_SOCKETS at once.
   - A page asks for what it lacks (`resync`); a second ask within RESYNC_EVERY_S gets
     the status only. A socket sending more than MESSAGES_PER_MINUTE is closed. */
import * as v from "valibot";
import { CLOSE, parseHolding, Resync } from "../../../shared/contract";
import { MINUTE_S } from "../../../shared/durations";
import type { LiveOut } from "../collection/collector";
import type { StationView } from "./view";

export const MAX_SOCKETS = 300;
const RESYNC_EVERY_S = 10;
export const MESSAGES_PER_MINUTE = 30;

interface Attachment {
  resyncAt: number;
  windowAt: number;
  count: number;
}

const refuse = (error: string, status: number, headers?: HeadersInit) => Response.json({ error }, { status, headers });

/** Browsers send Origin with a WebSocket upgrade; it must be this site. */
function sameSite(request: Request): boolean {
  const origin = request.headers.get("Origin");
  if (!origin) return true;
  try {
    return new URL(origin).host === new URL(request.url).host;
  } catch {
    return false;
  }
}

export class LiveHub implements LiveOut {
  constructor(
    private readonly ctx: DurableObjectState,
    private readonly view: StationView,
    private readonly now: () => number,
  ) {}

  accept(request: Request): Response {
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") return refuse("upgrade required", 426);
    if (!sameSite(request)) return refuse("forbidden", 403);
    if (this.ctx.getWebSockets().length >= MAX_SOCKETS) return refuse("busy", 503, { "Retry-After": String(MINUTE_S) });
    const [client, server] = Object.values(new WebSocketPair());
    const now = this.now();
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ resyncAt: now, windowAt: now, count: 0 } satisfies Attachment);
    server.send(JSON.stringify(this.view.sync(now, this.view.since(now, parseHolding(new URL(request.url))))));
    return new Response(null, { status: 101, webSocket: client });
  }

  collected(now: number, patchFrom: number | null) {
    this.publish(now, this.view.sinceSample(now, patchFrom));
  }

  dayChanged(now: number) {
    this.publish(now, null);
  }

  forecastChanged(now: number) {
    this.publish(now, null, false);
  }

  private publish(now: number, since: number | null, withDay = true): void {
    // Keep the cached status current even when there are no subscribers.
    this.view.refresh(now);
    const sockets = this.ctx.getWebSockets();
    if (!sockets.length) return;
    const text = JSON.stringify(this.view.sync(now, since, withDay));
    for (const ws of sockets) {
      try {
        ws.send(text);
      } catch {
        /* closed; the runtime drops it */
      }
    }
  }

  message(ws: WebSocket, data: string | ArrayBuffer): void {
    const now = this.now();
    const a = (ws.deserializeAttachment() ?? { resyncAt: 0, windowAt: now, count: 0 }) as Attachment;
    if (now - a.windowAt >= MINUTE_S) {
      a.windowAt = now;
      a.count = 0;
    }
    if (++a.count > MESSAGES_PER_MINUTE) {
      ws.close(CLOSE.tooMany, "too many messages");
      return;
    }
    let ask: Resync | null = null;
    try {
      ask = v.parse(Resync, JSON.parse(typeof data === "string" ? data : ""));
    } catch {
      /* not a resync */
    }
    if (ask) {
      const full = now - a.resyncAt >= RESYNC_EVERY_S;
      if (full) a.resyncAt = now;
      ws.send(JSON.stringify(this.view.sync(now, this.view.since(now, ask), full)));
    }
    ws.serializeAttachment(a);
  }
}
