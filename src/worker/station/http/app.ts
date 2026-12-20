/* The station's HTTP API. Residents read status and history without signing in; the
   rest needs the operator session. Every answer names the build and is not cached. An
   unknown path is 404 for everyone: an outdated page that calls a removed endpoint must
   not take the answer for a lost session. */
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { createMiddleware } from "hono/factory";
import { loginError } from "../../../shared/auth";
import { BUILD, BUILD_HEADER } from "../../../shared/build";
import { parseHolding, PROTOCOL, type Health, type Ping } from "../../../shared/contract";
import { addDays, calendarDayMs, dayAt } from "../../../shared/siteTime";
import { DeyeNonJsonError, type Deye } from "../../deye/client";
import type { TelegramCall } from "../../telegram/api";
import { telegramStatus } from "../../telegram/messages";
import { handleWebhook, TELEGRAM_PATH } from "../../telegram/webhook";
import { readReading } from "../collect";
import { operatorReady, type StationEnv } from "../config";
import { DEVICE_RETENTION_DAYS, SAMPLES_RETENTION_DAYS } from "../constants";
import { addDaysCount } from "../dates";
import { readDevice, readTrends } from "../device";
import { gridEvents } from "../grid";
import { exportRows, IMPORT_MAX_DAYS, importDays, importRows, purge, readMonth, readYear, refreshMonth, TABLES, type Table } from "../history";
import { readBatteryConfig, readBatteryHealth, readJob } from "../jobs";
import { recipients } from "../monitor/alerts";
import { problems, readFacts } from "../monitor/problems";
import type { LiveHub } from "../live/hub";
import { readPatch, type StationView } from "../live/view";
import { readSettings, updateSettings } from "../settings";
import type { Sql } from "../sql";
import { failed, succeeded, waitFor } from "./pinGuard";
import { sameSecret } from "../../crypto";

/** Deye device serials are short letters and digits. */
const SERIAL = /^[A-Za-z0-9_-]{1,64}$/;
const IMPORT_MAX_BYTES = 16 * 1024 * 1024;
import { clientKey, COOKIE, COOKIE_MAX_AGE, newSession, revokeSessions, validSession } from "./session";

export interface AppDeps {
  sql: Sql;
  env: StationEnv;
  zone: string;
  now(): number;
  deye: Deye;
  view: StationView;
  hub: LiveHub;
  telegram: TelegramCall | null;
  /** Runs a collection now, at most once a minute. */
  collectNow(): Promise<{ ok: true; observedAt: number | null } | { ok: false; retryAfter: number }>;
}

type Env = { Variables: { operator: boolean } };
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

export function buildApp(deps: AppDeps) {
  const { sql, env, zone, view, hub } = deps;
  const now = () => Math.floor(deps.now());
  const today = () => dayAt(now(), zone);
  const secure = (c: Context) => new URL(c.req.url).protocol === "https:";
  const changed = () => { const t = now(); view.refresh(t); hub.broadcast(view.sync(t, null)); };
  const app = new Hono<Env>();

  const operator = createMiddleware<Env>(async (c, next) => {
    const ok = operatorReady(env) && await validSession(sql, env, getCookie(c, COOKIE), now());
    c.set("operator", ok);
    if (!ok) return c.json({ error: "unauthorized" }, 401);
    await next();
  });

  app.use("*", async (c, next) => {
    await next();
    c.header("Cache-Control", "no-store");
    c.header(BUILD_HEADER, BUILD);
  });

  /* ── Public ── */

  app.get("/api/live", (c) => hub.accept(c.req.raw));

  app.get("/api/status", (c) => {
    const holding = parseHolding(new URL(c.req.url)) ?? { date: null, after: null };
    const t = now();
    return c.json(view.sync(t, view.since(t, holding)));
  });

  app.get("/api/history", (c) => {
    const range = c.req.query("range") || "day";
    const date = c.req.query("date") || today();
    if (!DAY_RE.test(date) || calendarDayMs(date) == null) return c.json({ error: "bad date" }, 400);
    if (range === "day") return c.json(readPatch(sql, zone, date, null));
    if (range === "month") return c.json({ date, points: readMonth(sql, date) });
    if (range === "year") return c.json({ date, points: readYear(sql, date) });
    return c.json({ error: "bad range" }, 400);
  });

  app.post(TELEGRAM_PATH, async (c) => {
    const token = env.TELEGRAM_BUILDING_BOT_TOKEN, secret = env.TELEGRAM_BUILDING_WEBHOOK_SECRET;
    if (!token || !secret || !deps.telegram) return c.json({ error: "not found" }, 404);
    return handleWebhook(c.req.raw, { secret, groupId: env.TELEGRAM_BUILDING_GROUP_ID, statisticsUrl: env.TELEGRAM_BUILDING_STATISTICS_URL,
      recipients: recipients(env.TELEGRAM_ALERT_USER_IDS) }, () => telegramStatus(readReading(sql), now()), deps.telegram);
  });

  app.post("/api/login", async (c) => {
    if (!operatorReady(env)) return c.json({ ok: false, error: loginError.notConfigured }, 503);
    const t = now();
    const client = await clientKey(env.SESSION_SECRET, c.req.header("CF-Connecting-IP") ?? null);
    const wait = waitFor(sql, client, t);
    if (wait > 0) {
      c.header("Retry-After", String(wait));
      return c.json({ ok: false, error: loginError.rateLimited, retryAfter: wait }, 429);
    }
    const body = await c.req.json<{ pin?: unknown }>().catch(() => null);
    if (typeof body?.pin !== "string" || !sameSecret(body.pin, env.APP_PIN)) {
      const retryAfter = failed(sql, client, t);
      return c.json({ ok: false, error: loginError.invalidPin, retryAfter }, 401);
    }
    succeeded(sql, client);
    setCookie(c, COOKIE, await newSession(sql, env, t), { path: "/", httpOnly: true, secure: secure(c), sameSite: "Lax", maxAge: COOKIE_MAX_AGE });
    return c.json({ ok: true, session: { role: "operator" } });
  });

  app.post("/api/logout", (c) => {
    deleteCookie(c, COOKIE, { path: "/", httpOnly: true, secure: secure(c), sameSite: "Lax" });
    return c.json({ ok: true });
  });

  /* ── Operator ── */

  app.get("/api/events", operator, (c) => {
    const days = Math.min(14, Math.max(1, Math.round(Number(c.req.query("days")) || 7)));
    return c.json({ days, events: gridEvents(sql, now() - days * 86_400) });
  });

  app.get("/api/device", operator, (c) => c.json(readDevice(sql, now())));

  app.get("/api/device/history", operator, (c) => {
    const days = Math.min(DEVICE_RETENTION_DAYS, Math.max(1, Math.round(Number(c.req.query("days")) || 7)));
    const keys = (c.req.query("keys") || "").split(",").map((k) => k.trim()).filter(Boolean).slice(0, 12);
    const sn = (c.req.query("sn") || "").trim();
    if (!keys.length || !SERIAL.test(sn)) return c.json({ error: "a device serial and keys are required" }, 400);
    return c.json(readTrends(sql, sn, days, keys, now()));
  });

  app.get("/api/battery/health", operator, (c) => c.json(readBatteryHealth(sql)));

  app.get("/api/settings", operator, (c) => c.json(readSettings(sql)));
  app.post("/api/settings", operator, async (c) => {
    const body = await c.req.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) return c.json({ ok: false, error: "bad body" }, 400);
    const out = updateSettings(sql, body as Record<string, unknown>);
    if (out.ok) changed();
    return c.json(out, out.ok ? 200 : 400);
  });

  app.post("/api/_poll", operator, async (c) => {
    const out = await deps.collectNow();
    if (!out.ok) { c.header("Retry-After", String(out.retryAfter)); return c.json(out, 429); }
    return c.json(out);
  });

  app.post("/api/_logout_all", operator, (c) => {
    const epoch = revokeSessions(sql);
    deleteCookie(c, COOKIE, { path: "/", httpOnly: true, secure: secure(c), sameSite: "Lax" });
    return c.json({ ok: true, epoch });
  });

  /** For an outside uptime monitor: 200 while collection works, 503 with the problems' kinds otherwise. */
  app.get("/api/ping", (c) => {
    const found = problems(readFacts(sql, deps.deye.loginStatus()), now());
    return c.json({ ok: !found.length, problems: found.map((p) => p.kind) } satisfies Ping, found.length ? 503 : 200);
  });

  app.get("/api/_health", operator, (c) => {
    const t = now();
    const h = sql.one<{ last_poll_ok: number | null; last_error: string | null; last_error_at: number | null; last_trend_at: number | null }>(
      "SELECT last_poll_ok, last_error, last_error_at, last_trend_at FROM health")!;
    const last = sql.one<{ ts: number | null }>("SELECT MAX(ts) AS ts FROM samples")!.ts;
    const login = deps.deye.loginStatus();
    const found = problems(readFacts(sql, login), t);
    // Always 200: the operator's page reads the problems; /api/ping is for monitors.
    return c.json({
      ok: !found.length, serverTime: t, build: BUILD, protocol: PROTOCOL, problems: found,
      lastPollOk: h.last_poll_ok, lastError: h.last_error ? { at: h.last_error_at, msg: h.last_error } : null,
      deyeLogin: login, operatorReady: operatorReady(env),
      battery: { cutoffSoc: view.current(t).battery.cutoffSoc, cutoffFrom: view.current(t).battery.cutoffFrom, deyeShutdown: readBatteryConfig(sql)?.shutdown ?? null,
        deyeRefused: (readJob(sql, "batteryConfig")?.state as { error?: string } | null)?.error ?? null },
      alerts: { recipients: recipients(env.TELEGRAM_ALERT_USER_IDS).length, bot: !!deps.telegram },
      samples: { lastTs: last }, deviceSamples: { lastTs: h.last_trend_at },
      jobs: sql.all("SELECT name, next_run, last_run, last_error FROM jobs ORDER BY name"),
      usage: sql.usage(),
    } satisfies Health & Record<string, unknown>);
  });

  app.post("/api/_backfill", operator, async (c) => {
    const from = c.req.query("from") ?? "", to = c.req.query("to") || today();
    if (!DAY_RE.test(from) || calendarDayMs(from) == null || !DAY_RE.test(to) || calendarDayMs(to) == null) return c.json({ ok: false, error: "from/to must be YYYY-MM-DD" }, 400);
    if (from > to || to > today()) return c.json({ ok: false, error: "from must be <= to <= today" }, 400);
    if (from < addDays(today(), -SAMPLES_RETENTION_DAYS)) return c.json({ ok: false, error: `from is older than the ${SAMPLES_RETENTION_DAYS}-day sample window` }, 400);
    if (addDaysCount(from, to) > IMPORT_MAX_DAYS) return c.json({ ok: false, error: `at most ${IMPORT_MAX_DAYS} days per call` }, 400);
    const out = await importDays(sql, deps.deye, from, to, zone, now());
    if (out.days.includes(today())) changed();
    return c.json(out, out.failed ? 207 : 200);
  });

  app.post("/api/_refresh_month", operator, async (c) => {
    const ym = c.req.query("month") ?? "";
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(ym) || ym > today().slice(0, 7)) return c.json({ ok: false, error: "month must be YYYY-MM, not in the future" }, 400);
    const write = c.req.query("confirm") === "1";
    return c.json({ ok: true, dryRun: !write, ...(await refreshMonth(sql, deps.deye, ym, write, today())) });
  });

  app.post("/api/_purge", operator, (c) => {
    const from = Number(c.req.query("from")), to = Number(c.req.query("to"));
    if (!Number.isInteger(from) || !Number.isInteger(to) || to <= from) return c.json({ ok: false, error: "from/to must be unix seconds, from < to" }, 400);
    if (to - from > 31 * 86_400) return c.json({ ok: false, error: "window > 31 days" }, 400);
    const out = purge(sql, from, to, c.req.query("confirm") === "1", zone, now());
    if (out.days.includes(today())) changed();
    return c.json({ ok: true, ...out });
  });

  const tableOf = (raw: string | undefined): Table | null => (TABLES as readonly string[]).includes(raw ?? "") ? raw as Table : null;

  app.get("/api/_export", operator, (c) => {
    const table = tableOf(c.req.query("table"));
    if (!table) return c.json({ error: `table must be one of ${TABLES.join(", ")}` }, 400);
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
    return new Response(stream, { headers: { "Content-Type": "application/x-ndjson" } });
  });

  // A table's export can be larger: send it in parts.
  const importLimit = bodyLimit({ maxSize: IMPORT_MAX_BYTES, onError: (c) => c.json({ ok: false, error: "send at most 16 MB at a time" }, 413) });
  app.post("/api/_import", operator, importLimit, async (c) => {
    const table = tableOf(c.req.query("table"));
    if (!table) return c.json({ ok: false, error: `table must be one of ${TABLES.join(", ")}` }, 400);
    const lines = (await c.req.text()).split("\n").filter((l) => l.trim());
    let rows: Record<string, unknown>[];
    try { rows = lines.map((l) => JSON.parse(l) as Record<string, unknown>); } catch { return c.json({ ok: false, error: "body must be NDJSON" }, 400); }
    const out = importRows(sql, table, rows, zone, now());
    if (out.inserted) changed();
    return c.json({ ok: true, inserted: out.inserted });
  });

  app.notFound((c) => c.json({ error: "not found" }, 404));

  // Operators see the message (it can carry upstream detail); residents a generic error.
  app.onError((error, c) => {
    console.error("Request failed", error.message);
    const detail = error instanceof DeyeNonJsonError ? error.detail : undefined;
    return c.json(c.get("operator") ? { error: error.message, ...(detail && { detail }) } : { error: "internal error" }, 500);
  });

  return app;
}
