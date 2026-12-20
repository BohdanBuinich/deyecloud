/* The HTTP API, served by the station object. Residents read status and history without
   signing in; everything else needs the operator session. */
import { Hono, type Context } from "hono";
import { BUILD, BUILD_HEADER } from "../../shared/build";
import { addDays, calendarDayMs, dayAt } from "../../shared/siteTime";
import type { Deye } from "../deye/client";
import { DeyeNonJsonError } from "../deye/client";
import { addDaysCount } from "./dates";
import type { TelegramCall } from "../telegram/api";
import { telegramStatus } from "../telegram/messages";
import { handleWebhook } from "../telegram/webhook";
import { recipients } from "./alerts";
import { readReading } from "./collect";
import { operatorReady, type StationEnv } from "./config";
import { STALE_AFTER_S } from "../../shared/freshness";
import { DEVICE_RETENTION_DAYS, SAMPLES_RETENTION_DAYS } from "./constants";
import { readDevice, readTrends } from "./device";
import { gridEvents } from "./grid";
import { exportRows, IMPORT_MAX_DAYS, importDays, importRows, purge, readDay, readMonth, readYear, refreshMonth, TABLES, type Table } from "./history";
import { readBatteryHealth } from "./jobs";
import { dayMessage, snapshotMessage, type LiveHub } from "./live";
import { clearCookie, isOperator, login, revokeSessions } from "./session";
import { readSettings, updateSettings } from "./settings";
import type { Sql } from "./sql";

export interface StationDeps {
  sql: Sql;
  env: StationEnv;
  zone: string;
  now(): number;
  deye: Deye;
  hub: LiveHub;
  /** The bot's API, when a bot token is configured. */
  telegram: TelegramCall | null;
  /** Runs a collection now, at most once a minute. */
  collectNow(): Promise<{ ok: true; observedAt: number | null } | { ok: false; retryAfter: number }>;
}

const PUBLIC = new Set(["/api/status", "/api/live", "/api/history"]);
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

export function buildApp(deps: StationDeps) {
  const { sql, env, zone, hub } = deps;
  const now = () => Math.floor(deps.now());
  const today = () => dayAt(now(), zone);
  const secure = (c: Context) => new URL(c.req.url).protocol === "https:";
  const changed = () => hub.broadcast(dayMessage(sql, env, zone, now()));
  const app = new Hono<{ Variables: { operator: boolean } }>();

  app.use("/api/*", async (c, next) => { await next(); c.header("Cache-Control", "no-store"); c.header(BUILD_HEADER, BUILD); });

  // An unknown path is 404 for everyone, before the session check: an outdated app that
  // calls a removed endpoint must not take the answer for a lost session.
  let known: Set<string> | null = null;
  app.use("/api/*", async (c, next) => {
    known ??= new Set(app.routes.filter((r) => r.method !== "ALL" && !r.path.includes("*")).map((r) => `${r.method} ${r.path}`));
    if (!known.has(`${c.req.method} ${c.req.path}`)) return c.json({ error: "not found" }, 404);
    await next();
  });

  app.post("/api/telegram/building", async (c) => {
    const token = env.TELEGRAM_BUILDING_BOT_TOKEN, secret = env.TELEGRAM_BUILDING_WEBHOOK_SECRET;
    if (!token || !secret || !deps.telegram) return c.json({ error: "not found" }, 404);
    return handleWebhook(c.req.raw, { secret, groupId: env.TELEGRAM_BUILDING_GROUP_ID, statisticsUrl: env.TELEGRAM_BUILDING_STATISTICS_URL,
      recipients: recipients(env.TELEGRAM_ALERT_USER_IDS) }, () => telegramStatus(readReading(sql), now()), deps.telegram);
  });

  app.post("/api/login", async (c) => {
    const body = await c.req.json<{ pin?: unknown }>().catch(() => null);
    const out = await login(sql, env, body?.pin, now(), secure(c));
    if (out.ok) { c.header("Set-Cookie", out.cookie); return c.json({ ok: true, session: { role: "operator" } }); }
    if (out.status === 429) c.header("Retry-After", String(out.retryAfter));
    return c.json({ ok: false, error: out.error, ...(out.retryAfter != null && { retryAfter: out.retryAfter }) }, out.status);
  });
  app.post("/api/logout", (c) => { c.header("Set-Cookie", clearCookie(secure(c))); return c.json({ ok: true }); });

  app.use("/api/*", async (c, next) => {
    const operator = await isOperator(sql, env, c.req.raw, now());
    c.set("operator", operator);
    if (!operator && !(c.req.method === "GET" && PUBLIC.has(c.req.path)) && c.req.path !== "/api/session") return c.json({ error: "unauthorized" }, 401);
    await next();
  });

  app.get("/api/session", (c) => c.json({ role: c.get("operator") ? "operator" : "public" }));

  app.get("/api/live", (c) => c.req.header("Upgrade")?.toLowerCase() === "websocket" ? hub.accept(c.req.raw) : c.json({ error: "upgrade required" }, 426));

  app.get("/api/status", (c) => {
    const { status, day } = snapshotMessage(sql, env, zone, now());
    return c.json({ status, day });
  });

  app.get("/api/history", (c) => {
    const range = c.req.query("range") || "day";
    const date = c.req.query("date") || today();
    if (calendarDayMs(date) == null) return c.json({ error: "bad date" }, 400);
    if (range === "day") return c.json(readDay(sql, date, zone));
    if (range === "month") return c.json({ date, points: readMonth(sql, date) });
    if (range === "year") return c.json({ date, points: readYear(sql, date) });
    return c.json({ error: "bad range" }, 400);
  });

  app.get("/api/events", (c) => {
    const days = Math.min(14, Math.max(1, Math.round(Number(c.req.query("days")) || 7)));
    return c.json({ days, events: gridEvents(sql, now() - days * 86_400) });
  });

  app.get("/api/device", (c) => c.json(readDevice(sql, now())));
  app.get("/api/device/history", (c) => {
    const days = Math.min(DEVICE_RETENTION_DAYS, Math.max(1, Math.round(Number(c.req.query("days")) || 7)));
    const keys = (c.req.query("keys") || "").split(",").map((k) => k.trim()).filter(Boolean).slice(0, 12);
    const sn = (c.req.query("sn") || "").trim();
    if (!keys.length || !sn) return c.json({ error: "sn and keys required" }, 400);
    return c.json(readTrends(sql, sn, days, keys, now()));
  });
  app.get("/api/battery/health", (c) => c.json(readBatteryHealth(sql)));

  app.get("/api/settings", (c) => c.json(readSettings(sql)));
  app.post("/api/settings", async (c) => {
    const body = await c.req.json<Record<string, unknown> | null>().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) return c.json({ ok: false, error: "bad body" }, 400);
    const out = updateSettings(sql, body);
    if (out.ok) changed();
    return c.json(out, out.ok ? 200 : 400);
  });

  app.post("/api/_poll", async (c) => {
    const out = await deps.collectNow();
    if (!out.ok) { c.header("Retry-After", String(out.retryAfter)); return c.json(out, 429); }
    return c.json(out);
  });
  app.post("/api/_logout_all", (c) => {
    const epoch = revokeSessions(sql);
    c.header("Set-Cookie", clearCookie(secure(c)));
    return c.json({ ok: true, epoch });
  });

  app.get("/api/_health", (c) => {
    const t = now();
    const h = sql.one<{ last_poll_ok: number | null; last_error: string | null; last_error_at: number | null; frozen_since: number | null; last_trend_at: number | null }>(
      "SELECT last_poll_ok, last_error, last_error_at, frozen_since, last_trend_at FROM health")!;
    const last = sql.one<{ ts: number | null }>("SELECT MAX(ts) AS ts FROM samples")!.ts;
    const activity = Math.max(last ?? 0, h.last_poll_ok ?? 0);
    const body = {
      ok: activity > 0 && t - activity <= STALE_AFTER_S, serverTime: new Date(t * 1000).toISOString(),
      lastPollOk: h.last_poll_ok, lastError: h.last_error && { at: h.last_error_at, msg: h.last_error },
      frozenSince: h.frozen_since, deyeLogin: deps.deye.loginStatus(), operatorReady: operatorReady(env),
      samples: { lastTs: last, ageMinutes: last == null ? null : Math.floor((t - last) / 60) },
      deviceSamples: { lastTs: h.last_trend_at },
      jobs: sql.all("SELECT name, next_run, last_run, last_error FROM jobs ORDER BY name"),
      usage: sql.usage(),
    };
    return c.json(body, body.ok ? 200 : 503);
  });

  app.post("/api/_backfill", async (c) => {
    const from = c.req.query("from") ?? "", to = c.req.query("to") || today();
    if (!DAY_RE.test(from) || calendarDayMs(from) == null || !DAY_RE.test(to) || calendarDayMs(to) == null) return c.json({ ok: false, error: "from/to must be YYYY-MM-DD" }, 400);
    if (from > to || to > today()) return c.json({ ok: false, error: "from must be <= to <= today" }, 400);
    if (from < addDays(today(), -SAMPLES_RETENTION_DAYS)) return c.json({ ok: false, error: `from is older than the ${SAMPLES_RETENTION_DAYS}-day sample window` }, 400);
    if (addDaysCount(from, to) > IMPORT_MAX_DAYS) return c.json({ ok: false, error: `at most ${IMPORT_MAX_DAYS} days per call` }, 400);
    const out = await importDays(sql, deps.deye, from, to, zone, now());
    if (out.days.includes(today())) changed();
    return c.json(out, out.failed ? 207 : 200);
  });

  app.post("/api/_refresh_month", async (c) => {
    const ym = c.req.query("month") ?? "";
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(ym) || ym > today().slice(0, 7)) return c.json({ ok: false, error: "month must be YYYY-MM, not in the future" }, 400);
    const write = c.req.query("confirm") === "1";
    return c.json({ ok: true, dryRun: !write, ...(await refreshMonth(sql, deps.deye, ym, write, today())) });
  });

  app.post("/api/_purge", (c) => {
    const from = Number(c.req.query("from")), to = Number(c.req.query("to"));
    if (!Number.isInteger(from) || !Number.isInteger(to) || to <= from) return c.json({ ok: false, error: "from/to must be unix seconds, from < to" }, 400);
    if (to - from > 31 * 86_400) return c.json({ ok: false, error: "window > 31 days" }, 400);
    const out = purge(sql, from, to, c.req.query("confirm") === "1", zone, now());
    if (out.days.includes(today())) changed();
    return c.json({ ok: true, ...out });
  });

  app.get("/api/_export", (c) => {
    const table = c.req.query("table") as Table;
    if (!TABLES.includes(table)) return c.json({ error: `table must be one of ${TABLES.join(", ")}` }, 400);
    const rows = exportRows(sql, table);
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        let chunk = "";
        for (let i = 0; i < 500; i++) {
          const next = rows.next();
          if (next.done) { if (chunk) controller.enqueue(encoder.encode(chunk)); controller.close(); return; }
          chunk += JSON.stringify(next.value) + "\n";
        }
        controller.enqueue(encoder.encode(chunk));
      },
    });
    return new Response(stream, { headers: { "Content-Type": "application/x-ndjson", "Cache-Control": "no-store" } });
  });

  app.post("/api/_import", async (c) => {
    const table = c.req.query("table") as Table;
    if (!TABLES.includes(table)) return c.json({ ok: false, error: `table must be one of ${TABLES.join(", ")}` }, 400);
    const lines = (await c.req.text()).split("\n").filter((l) => l.trim());
    let rows: Record<string, unknown>[];
    try { rows = lines.map((l) => JSON.parse(l)); } catch { return c.json({ ok: false, error: "body must be NDJSON" }, 400); }
    const out = importRows(sql, table, rows, zone, now());
    if (out.inserted) changed();
    return c.json({ ok: true, inserted: out.inserted });
  });

  app.all("/api/*", (c) => c.json({ error: "not found" }, 404));

  // Operators see the message (it can carry upstream detail); residents a generic error.
  app.onError((error, c) => {
    console.error("Request failed", error.message);
    const detail = error instanceof DeyeNonJsonError ? error.detail : undefined;
    return c.json(c.get("operator") ? { error: error.message, ...(detail && { detail }) } : { error: "internal error" }, 500);
  });

  return app;
}
