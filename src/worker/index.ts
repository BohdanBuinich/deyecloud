/* The Worker only routes: /api/* goes to the station object, everything else is the
   app's static files. Its cron is a watchdog that restarts collection if needed. */
import type { Env } from "./env";
import { stationId } from "./station/config";

export { Station } from "./station/Station";

function station(env: Env, ctx: ExecutionContext) {
  const id = stationId(env);
  return id ? ctx.exports.Station.getByName(id) : null;
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(request);
    const stub = station(env, ctx);
    if (!stub) return Response.json({ error: "DEYE_STATION_ID is not configured" }, { status: 503, headers: { "Cache-Control": "no-store" } });
    return stub.fetch(request);
  },
  async scheduled(_event, env, ctx) {
    const stub = station(env, ctx);
    if (stub && await stub.ensureAlarm()) console.warn("Station alarm was missing; restarted");
  },
} satisfies ExportedHandler<Env>;
