import { describe, expect, it, vi } from "vitest";
import { dayBounds } from "../../../shared/siteTime";
import type { StationEnv } from "../config";
import { importRows } from "../history";
import type { LiveHub, LiveMessage } from "../live";
import { buildApp, type StationDeps } from "../routes";
import { BUILD } from "../../../shared/build";
import { fakeDeye, freshStation } from "./helpers";

const NOW = Math.floor(Date.parse("2026-12-10T12:00:00+02:00") / 1000);
const ZONE = "Europe/Kyiv";
const ENV: StationEnv = {
  DEYE_BASE_URL: "https://deye.test/v1.0", DEYE_APP_ID: "a", DEYE_APP_SECRET: "s", DEYE_EMAIL: "e", DEYE_PASSWORD: "p",
  DEYE_STATION_ID: "1", APP_PIN: "123456", SESSION_SECRET: "x".repeat(32), BUILDING_NAME: "Будинок 5",
};

function station(over: Partial<StationDeps> = {}) {
  const sql = freshStation();
  let clock = NOW;
  const sent: LiveMessage[] = [];
  const hub: LiveHub = { accept: () => new Response(null, { status: 200 }), broadcast: (m) => { sent.push(m); } };
  const deps: StationDeps = {
    sql, env: ENV, zone: ZONE, now: () => clock, deye: fakeDeye(sql, {}, () => clock).deye, hub, telegram: null,
    collectNow: vi.fn(async () => ({ ok: true as const, observedAt: NOW - 30 })), ...over,
  };
  const app = buildApp(deps);
  const call = (path: string, init: RequestInit = {}) => app.request(`https://monitor.test${path}`, init);
  const login = async (pin = "123456") => call("/api/login", { method: "POST", body: JSON.stringify({ pin }), headers: { "Content-Type": "application/json" } });
  const operator = async () => {
    const cookie = (await login()).headers.get("Set-Cookie")!.split(";")[0];
    return (path: string, init: RequestInit = {}) => call(path, { ...init, headers: { ...init.headers, Cookie: cookie } });
  };
  return { sql, call, login, operator, sent, deps, tick: (s: number) => { clock += s; } };
}

const sample = (ts: number) => ({ ts, use_power: 500, grid_power: 500, batt_power: -50, soc: 80, grid_v: 230 });

describe("public routes", () => {
  it("returns status and today's day without a session", async () => {
    const { sql, call } = station();
    const [start] = dayBounds("2026-12-10", ZONE);
    importRows(sql, "samples", [sample(start), sample(start + 60)], ZONE, NOW);
    sql.run("INSERT INTO reading (id, observed_at, soc, batt_power, use_power, grid_power, grid_v) VALUES (1, ?, 80, -50, 500, 500, 230)", NOW - 30);
    const res = await call("/api/status");
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    const body = await res.json() as any;
    expect(body.status).toMatchObject({ reading: { observedAt: NOW - 30, soc: 80, socKnown: true }, power: { on: true }, lowSoc: 20,
      station: { name: "Будинок 5", address: null }, battery: { capKwh: null, floorSoc: null } });
    expect(body.day).toMatchObject({ date: "2026-12-10", points: [{ ts: start }, { ts: start + 60 }] });
  });

  it("reads day, month and year history and rejects bad input", async () => {
    const { call } = station();
    expect((await call("/api/history?range=day&date=2026-12-09")).status).toBe(200);
    expect(await (await call("/api/history?range=month&date=2026-12-09")).json()).toEqual({ date: "2026-12-09", points: [] });
    expect((await call("/api/history?range=week")).status).toBe(400);
    expect((await call("/api/history?range=day&date=2026-02-30")).status).toBe(400);
  });

  it("asks for a WebSocket upgrade on /api/live", async () => {
    const { call } = station();
    expect((await call("/api/live")).status).toBe(426);
    expect((await call("/api/live", { headers: { Upgrade: "websocket" } })).status).toBe(200);
  });

  it("keeps operator routes closed", async () => {
    const { call } = station();
    for (const path of ["/api/device", "/api/settings", "/api/events", "/api/_health", "/api/_export?table=samples", "/api/battery/health"]) {
      expect([path, (await call(path)).status]).toEqual([path, 401]);
    }
    expect((await call("/api/_poll", { method: "POST" })).status).toBe(401);
  });

  it("answers unknown API paths with 404 before asking for a session, so an outdated app never looks signed out", async () => {
    const { call, operator } = station();
    for (const path of ["/api/nothing", "/api/building/status"]) expect([path, (await call(path)).status]).toEqual([path, 404]);
    expect((await call("/api/settings", { method: "DELETE" })).status).toBe(404);
    expect((await (await operator())("/api/nothing")).status).toBe(404);
    expect((await call("/api/telegram/building", { method: "POST" })).status).toBe(404);
  });

  it("names the server's build on every API answer", async () => {
    const { call } = station();
    for (const path of ["/api/status", "/api/settings", "/api/nothing"]) expect([path, (await call(path)).headers.get("X-App-Build")]).toEqual([path, BUILD]);
  });
});

describe("sessions", () => {
  it("signs in with the PIN and opens operator routes", async () => {
    const { login, operator, call } = station();
    const res = await login();
    expect(res.status).toBe(200);
    expect(res.headers.get("Set-Cookie")).toMatch(/^deye_auth=\d+\.0\.[0-9a-f]{64}; Path=\/; HttpOnly; Secure; SameSite=Lax; Max-Age=31536000$/);
    const op = await operator();
    expect((await op("/api/settings")).status).toBe(200);
    expect(await (await op("/api/session")).json()).toEqual({ role: "operator" });
    expect(await (await call("/api/session")).json()).toEqual({ role: "public" });
  });

  it("holds wrong PINs after three free attempts", async () => {
    const { login, tick } = station();
    for (let i = 0; i < 2; i++) expect(await (await login("000000")).json()).toEqual({ ok: false, error: "invalid_pin", retryAfter: 0 });
    expect(await (await login("000000")).json()).toEqual({ ok: false, error: "invalid_pin", retryAfter: 5 });
    const held = await login();
    expect(held.status).toBe(429);
    expect(held.headers.get("Retry-After")).toBe("5");
    tick(5);
    expect((await login()).status).toBe(200);
  });

  it("revokes every session at once", async () => {
    const { operator } = station();
    const op = await operator();
    expect((await op("/api/_logout_all", { method: "POST" })).status).toBe(200);
    expect((await op("/api/settings")).status).toBe(401);
  });

  it("refuses sign-in when the operator secrets are weak", async () => {
    const { login } = station({ env: { ...ENV, SESSION_SECRET: "short" } });
    expect(await (await login()).json()).toEqual({ ok: false, error: "operator_not_configured" });
  });
});

describe("operator routes", () => {
  it("validates and saves settings", async () => {
    const op = await station().operator();
    const bad = await op("/api/settings", { method: "POST", body: JSON.stringify({ lowSoc: 99 }) });
    expect(bad.status).toBe(400);
    const good = await op("/api/settings", { method: "POST", body: JSON.stringify({ capKwh: 15, lowSoc: 25, rate: "" }) });
    expect(await good.json()).toEqual({ ok: true, settings: { capKwh: 15, lowSoc: 25, rate: null } });
  });

  it("runs a manual poll and passes its retry time", async () => {
    const collectNow = vi.fn(async () => ({ ok: false as const, retryAfter: 42 }));
    const op = await station({ collectNow }).operator();
    const res = await op("/api/_poll", { method: "POST" });
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("42");
  });

  it("exports NDJSON and imports it, broadcasting the changed day", async () => {
    const a = station();
    const [start] = dayBounds("2026-12-10", ZONE);
    importRows(a.sql, "samples", [sample(start), sample(start + 60)], ZONE, NOW);
    const exported = await (await (await a.operator())("/api/_export?table=samples")).text();
    expect(exported.trim().split("\n").map((l) => JSON.parse(l).ts)).toEqual([start, start + 60]);
    const b = station();
    const res = await (await b.operator())("/api/_import?table=samples", { method: "POST", body: exported });
    expect(await res.json()).toEqual({ ok: true, inserted: 2 });
    expect(b.sent.map((m) => m.type)).toEqual(["day"]);
    expect(b.sql.one("SELECT COUNT(*) AS n FROM samples")).toEqual({ n: 2 });
  });

  it("refuses a backfill outside the sample window", async () => {
    const op = await station().operator();
    expect((await op("/api/_backfill?from=2026-01-01&to=2026-01-02", { method: "POST" })).status).toBe(400);
    expect((await op("/api/_backfill?from=2026-12-11", { method: "POST" })).status).toBe(400);
  });

  it("reports health with jobs and the Deye login state", async () => {
    const op = await station().operator();
    const body = await (await op("/api/_health")).json() as any;
    expect(body).toMatchObject({ ok: false, deyeLogin: { fails: 0 }, samples: { lastTs: null }, jobs: [],
      usage: { rowsRead: expect.any(Number), rowsWritten: expect.any(Number), since: expect.any(Number) } });
  });
});
