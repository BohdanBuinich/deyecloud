/* The open dashboards. Sockets hibernate between messages; each one's attachment keeps
   its rate state.

   - Only pages of this site may connect (the Origin check), at most MAX_SOCKETS at once.
   - A page asks for what it lacks (`resync`); a second ask within RESYNC_EVERY_S gets
     the status only. A socket sending more than MESSAGES_PER_MINUTE is closed. */
import * as v from "valibot";
import { parseHolding, Resync, type Sync } from "../../../shared/contract";
import type { StationView } from "./view";

export const MAX_SOCKETS = 300;
export const RESYNC_EVERY_S = 10;
export const MESSAGES_PER_MINUTE = 30;

interface Attachment { resyncAt: number; windowAt: number; count: number }

const json = (body: unknown, status: number, headers: Record<string, string> = {}) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } });

/** Browsers send Origin with a WebSocket upgrade; it must be this site. */
export function sameSite(request: Request): boolean {
  const origin = request.headers.get("Origin");
  if (!origin) return true;
  try { return new URL(origin).host === new URL(request.url).host; } catch { return false; }
}

export class LiveHub {
  constructor(private readonly ctx: DurableObjectState, private readonly view: StationView, private readonly now: () => number) {}

  accept(request: Request): Response {
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") return json({ error: "upgrade required" }, 426);
    if (!sameSite(request)) return json({ error: "forbidden" }, 403);
    // A page of the old protocol: refusing makes it fall back to HTTP, whose answers name
    // the new build, and it reloads.
    const holding = parseHolding(new URL(request.url));
    if (!holding) return json({ error: "reload" }, 426);
    if (this.ctx.getWebSockets().length >= MAX_SOCKETS) return json({ error: "busy" }, 503, { "Retry-After": "60" });
    const [client, server] = Object.values(new WebSocketPair());
    const now = this.now();
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ resyncAt: now, windowAt: now, count: 0 } satisfies Attachment);
    server.send(JSON.stringify(this.view.sync(now, this.view.since(now, holding))));
    return new Response(null, { status: 101, webSocket: client });
  }

  broadcast(sync: Sync): void {
    const text = JSON.stringify(sync);
    for (const ws of this.ctx.getWebSockets()) {
      try { ws.send(text); } catch { /* closed; the runtime drops it */ }
    }
  }

  message(ws: WebSocket, data: string | ArrayBuffer): void {
    const now = this.now();
    const a = (ws.deserializeAttachment() ?? { resyncAt: 0, windowAt: now, count: 0 }) as Attachment;
    if (now - a.windowAt >= 60) { a.windowAt = now; a.count = 0; }
    if (++a.count > MESSAGES_PER_MINUTE) {
      ws.close(1008, "too many messages");
      return;
    }
    let ask: Resync | null = null;
    try { ask = v.parse(Resync, JSON.parse(typeof data === "string" ? data : "")); } catch { /* not a resync */ }
    if (ask) {
      const full = now - a.resyncAt >= RESYNC_EVERY_S;
      if (full) a.resyncAt = now;
      ws.send(JSON.stringify(this.view.sync(now, this.view.since(now, ask), full)));
    }
    ws.serializeAttachment(a);
  }
}
