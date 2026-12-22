/* The Worker only routes: browsers' loading reports are logged here, the Telegram webhook
   is checked for its secret here (a stranger's request never wakes the station), the
   rest of /api/* goes to the station object, everything else is the app's static files.
   Its cron is a watchdog that restarts collection if needed. */
import { CLIENT_REPORT_PATH, clientReport } from "./clientReport";
import { sameSecret } from "./crypto";
import type { Env } from "./env";
import { stationId } from "./station/config";
import { WEBHOOK_PATH, WEBHOOK_SECRET_HEADER } from "./telegram/endpoint";

export { Station } from "./station/Station";

const refuse = (error: string, status: number) => Response.json({ error }, { status, headers: { "Cache-Control": "no-store" } });

function station(env: Env, ctx: ExecutionContext) {
  const id = stationId(env);
  return id ? ctx.exports.Station.getByName(id) : null;
}

const fromTelegram = (request: Request, secret: string | undefined) =>
  !!secret && sameSecret(request.headers.get(WEBHOOK_SECRET_HEADER) ?? "", secret);

export default {
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);
    if (!pathname.startsWith("/api/")) return env.ASSETS.fetch(request);
    if (pathname === CLIENT_REPORT_PATH) return clientReport(request, { limiter: env.CLIENT_REPORTS });
    if (pathname === WEBHOOK_PATH && !fromTelegram(request, env.TELEGRAM_BUILDING_WEBHOOK_SECRET)) return refuse("not found", 404);
    return station(env, ctx)?.fetch(request) ?? refuse("DEYE_STATION_ID is not configured", 503);
  },
  async scheduled(_event, env, ctx) {
    if (await station(env, ctx)?.ensureAlarm()) console.warn("Station alarm was missing; restarted");
  },
} satisfies ExportedHandler<Env>;
