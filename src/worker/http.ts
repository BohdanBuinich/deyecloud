import { Hono } from "hono";
import { calendarDayMs } from "../shared/siteTime";
import { batteryHealthCached } from "./batteryData";
import { isPublicBuildingRead } from "./buildingAccess";
import { readBuildingReading } from "./buildingTelemetry";
import { DeyeNonJsonError } from "./deyeHttp";
import { DEVICE_RETENTION_DAYS, stationDay, type ApiEnv } from "./env";
import { readHealth } from "./health";
import { mountMaintenance } from "./maintenance";
import { manualPoll } from "./collector";
import { readArchivedDay, readDevice, readEvents, readHistory, readStatus, readTrends } from "./readings";
import { ensureSchema, requireBuildingStation } from "./schema";
import { isOperator, mountSessionRoutes, revokeSessions } from "./session";
import { loadSettings, updateSettings } from "./settings";
import { telegramAlertRecipients } from "./telegramAlerts";
import { getTelegramStatus } from "./telegramMessages";

export const app = new Hono<ApiEnv>();

app.use("/api/*", async (c, next) => {
  c.header("Cache-Control", "no-store");
  await next();
});

app.post("/api/telegram/building", async (c) => {
  const env = c.env;
  const { TELEGRAM_BUILDING_BOT_TOKEN: botToken, TELEGRAM_BUILDING_WEBHOOK_SECRET: webhookSecret } = env;
  if (!botToken || !webhookSecret) return c.notFound();
  const config = {
    botToken, webhookSecret,
    groupId: env.TELEGRAM_BUILDING_GROUP_ID,
    statisticsUrl: env.TELEGRAM_BUILDING_STATISTICS_URL,
    alertRecipients: telegramAlertRecipients(env.TELEGRAM_ALERT_USER_IDS),
  };
  // The Telegram client is loaded only for webhook calls, not for every Worker start.
  const { handleBuildingTelegramWebhook } = await import("./buildingTelegram");
  return handleBuildingTelegramWebhook(c.req.raw, config, async () => {
    await ensureSchema(env);
    const station = await requireBuildingStation(env);
    return getTelegramStatus(await readBuildingReading(env.DB, station), Date.now() / 1000);
  });
});

app.use("/api/*", async (c, next) => { await ensureSchema(c.env); await next(); });

mountSessionRoutes(app);

app.use("/api/*", async (c, next) => {
  if (!isPublicBuildingRead(c.req.raw) && !(await isOperator(c.req.raw, c.env))) return c.json({ error: "unauthorized" }, 401);
  const station = await requireBuildingStation(c.env);
  if (c.req.queries("station")?.some((id) => id !== station)) return c.json({ error: "forbidden" }, 403);
  c.set("stationId", station);
  await next();
});

app.get("/api/_health", async (c) => {
  const health = await readHealth(c.env);
  return c.json(health, health.ok ? 200 : 503);
});

app.get("/api/building/status", async (c) => {
  const date = c.req.query("day");
  if (date == null) return c.json(await readStatus(c.env, c.get("stationId")));
  const after = c.req.query("after"), rev = c.req.query("rev");
  if (calendarDayMs(date) == null || (after != null && !/^\d{1,12}$/.test(after)) || (rev != null && !/^\d{1,12}$/.test(rev))) {
    return c.json({ error: "bad day request" }, 400);
  }
  return c.json(await readStatus(c.env, c.get("stationId"), { date, after: after == null ? null : Number(after), rev: rev ?? null }));
});

app.get("/api/history", async (c) => {
  const range = c.req.query("range") || "day";
  if (range !== "day" && range !== "month" && range !== "year") return c.json({ error: "bad range" }, 400);
  const date = c.req.query("date") || stationDay(c.env);
  if (calendarDayMs(date) == null) return c.json({ error: "bad date" }, 400);
  const history = await readHistory(c.env, range, date);
  if (history.range === "day" && !history.points.length && await isOperator(c.req.raw, c.env)) {
    const archived = await readArchivedDay(c.env, date, c.get("stationId"));
    if (archived) return c.json({ ...history, points: archived.points, totals: history.totals ?? archived.totals });
  }
  return c.json(history);
});

app.get("/api/building/events", async (c) => {
  const days = Math.min(14, Math.max(1, Math.round(Number(c.req.query("days")) || 7)));
  return c.json(await readEvents(c.env, days));
});

app.get("/api/device", async (c) => c.json(await readDevice(c.env)));

app.get("/api/device/history", async (c) => {
  const days = Math.min(DEVICE_RETENTION_DAYS, Math.max(1, Math.round(Number(c.req.query("days")) || 7)));
  const keys = (c.req.query("keys") || "").split(",").map((key) => key.trim()).filter(Boolean).slice(0, 12);
  const sn = (c.req.query("sn") || "").trim();
  if (!keys.length || !sn) return c.json({ error: "sn and keys required" }, 400);
  return c.json(await readTrends(c.env, sn, days, keys));
});

app.get("/api/battery/health", async (c) => {
  const days = Math.min(180, Math.max(7, Math.round(Number(c.req.query("days")) || 60)));
  return c.json(await batteryHealthCached(c.env, days));
});

app.get("/api/settings", async (c) => c.json(await loadSettings(c.env.DB)));
app.post("/api/settings", async (c) => {
  const body = await c.req.json<Record<string, unknown> | null>().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) return c.json({ ok: false, error: "bad body" }, 400);
  const result = await updateSettings(c.env.DB, body);
  return c.json(result, result.ok ? 200 : 400);
});

app.post("/api/_poll", async (c) => {
  const result = await manualPoll(c.env);
  if (!result.ok) c.header("Retry-After", String(result.retryAfter));
  return c.json(result, result.ok ? 200 : 429);
});
app.post("/api/_logout_all", revokeSessions);
mountMaintenance(app);

// Error body: full message only for a logged-in operator (it can carry upstream
// detail); everyone else gets a generic 500. Always logged.
app.onError(async (err, c) => {
  const msg = err.message;
  const detail = err instanceof DeyeNonJsonError ? err.detail : undefined;
  console.error("Request failed", msg);
  const op = await isOperator(c.req.raw, c.env).catch(() => false);
  return c.json(op ? { error: msg, ...(detail ? { detail } : {}) } : { error: "internal error" }, 500);
});

app.all("/api/*", (c) => c.json({ error: "not found" }, 404));

// SPA fallback (most non-API requests are served by the assets layer first).
// Tag everything noindex so a private friend-install never shows up in search.
app.all("*", async (c) => {
  const r = await c.env.ASSETS.fetch(c.req.raw);
  const res = new Response(r.body, r);
  res.headers.set("X-Robots-Tag", "noindex, nofollow");
  return res;
});
