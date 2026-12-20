/* The Worker only routes: browsers' loading reports are logged here, the Telegram webhook
   is checked for its secret here (a stranger's request never wakes the station), the
   rest of /api/* goes to the station object, everything else is the app's static files.
   Its cron is a watchdog that restarts collection if needed. */
import { CLIENT_REPORT_PATH, clientReport } from "./clientReport";
import { sameSecret } from "./crypto";
import type { Env } from "./env";
import { stationId } from "./station/config";
import { TELEGRAM_PATH, TELEGRAM_SECRET_HEADER } from "./telegram/webhook";

export { Station } from "./station/Station";

const json = (body: unknown, status: number) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

function station(env: Env, ctx: ExecutionContext) {
  const id = stationId(env);
  return id ? ctx.exports.Station.getByName(id) : null;
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(request);
    if (url.pathname === CLIENT_REPORT_PATH) return clientReport(request, { limiter: env.CLIENT_REPORTS });
    if (url.pathname === TELEGRAM_PATH) {
      const secret = env.TELEGRAM_BUILDING_WEBHOOK_SECRET;
      if (!secret || !sameSecret(request.headers.get(TELEGRAM_SECRET_HEADER) ?? "", secret)) return json({ error: "not found" }, 404);
    }
    const stub = station(env, ctx);
    if (!stub) return json({ error: "DEYE_STATION_ID is not configured" }, 503);
    return stub.fetch(request);
  },
  async scheduled(_event, env, ctx) {
    const stub = station(env, ctx);
    if (stub && await stub.ensureAlarm()) console.warn("Station alarm was missing; restarted");
  },
} satisfies ExportedHandler<Env>;
