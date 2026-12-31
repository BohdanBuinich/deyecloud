/* The Worker only routes: browsers' loading reports are logged here, the Telegram webhook
   is checked for its secret here (a stranger's request never wakes the station), the
   rest of /api/* goes to the station object. Static files are served before the Worker;
   any other address is a page of the app, unless it names a file.
   Its cron is a watchdog that restarts collection if needed. */
import { CLIENT_REPORT_PATH, clientReport } from "./clientReport";
import { sameSecret } from "./crypto";
import type { Env } from "./env";
import { stationId } from "./station/config";
import { WEBHOOK_PATH, WEBHOOK_SECRET_HEADER } from "./telegram/endpoint";

export { Station } from "./station/Station";

const refuse = (error: string, status: number) =>
  Response.json({ error }, { status, headers: { "Cache-Control": "no-store" } });

function station(env: Env, ctx: ExecutionContext) {
  const id = stationId(env);
  return id ? ctx.exports.Station.getByName(id) : null;
}

const fromTelegram = (request: Request, secret: string | undefined) =>
  !!secret && sameSecret(request.headers.get(WEBHOOK_SECRET_HEADER) ?? "", secret);

/** The app's page. A missing file is an error no browser keeps: right after a deploy, a file
 *  can be asked for before it has reached every Cloudflare location. */
function page(request: Request, env: Env): Response | Promise<Response> {
  const url = new URL(request.url);
  if (/\.[^/]*$/.test(url.pathname)) return refuse("not found", 404);
  return env.ASSETS.fetch(new Request(new URL("/", url), request));
}

export default {
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);
    if (!pathname.startsWith("/api/")) return page(request, env);
    if (pathname === CLIENT_REPORT_PATH) return clientReport(request, { limiter: env.CLIENT_REPORTS });
    if (pathname === WEBHOOK_PATH && !fromTelegram(request, env.TELEGRAM_BUILDING_WEBHOOK_SECRET))
      return refuse("not found", 404);
    return station(env, ctx)?.fetch(request) ?? refuse("DEYE_STATION_ID is not configured", 503);
  },
  async scheduled(_event, env, ctx) {
    if (await station(env, ctx)?.ensureAlarm()) console.warn("Station alarm was missing; restarted");
  },
} satisfies ExportedHandler<Env>;
