import { afterEach, describe, expect, it, vi } from "vitest";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { ensureBuildingDatabase, readBuildingReading, storeBuildingReading } from "../buildingTelemetry";
import { alertsConfigured } from "../alerts";

async function fixture(overrides: Record<string, string> = {}) {
  vi.resetModules();
  const sqlite = new DatabaseSync(":memory:");
  const DB = {
    prepare(sql: string) {
      const bind = (...args: SQLInputValue[]) => ({
        bind,
        async first() { return sqlite.prepare(sql).get(...args) ?? null; },
        async all() { return { results: sqlite.prepare(sql).all(...args) }; },
        async run() { return { meta: sqlite.prepare(sql).run(...args) }; },
      });
      return bind();
    },
    async batch(statements: D1PreparedStatement[]) {
      return Promise.all(statements.map((statement) => statement.run()));
    },
  } as unknown as D1Database;
  const worker = (await import("../index")).default;
  const env = {
    DB, ASSETS: {} as Fetcher, DEYE_BASE_URL: "https://test.invalid", DEYE_APP_ID: "", DEYE_APP_SECRET: "",
    DEYE_EMAIL: "", DEYE_PASSWORD: "", BUILDING_MODE: "1", SITE_TIME_ZONE: "Europe/Kyiv" as const,
    APP_PIN: "84261576", SESSION_SECRET: "test-only-session-secret-used-by-sqlite-fixture",
    DEYE_STATION_ID: "42", ...overrides,
  };
  const req = (path: string, cookie?: string, method = "GET", data?: unknown) => worker.fetch(new Request(`https://test.invalid${path}`, {
    method,
    headers: { ...(cookie && { cookie }), ...(data !== undefined && { "content-type": "application/json" }) },
    body: data === undefined ? undefined : JSON.stringify(data),
  }), env, { waitUntil() {}, passThroughOnException() {}, props: {} });
  async function login() {
    const response = await req("/api/login", undefined, "POST", { pin: env.APP_PIN });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ session: { building: true, role: "operator" } });
    return response.headers.get("Set-Cookie")!.split(";")[0];
  }
  return { sqlite, DB, env, req, login };
}

function stubDeye(lastUpdateTime: number) {
  vi.stubGlobal("fetch", async (input: string | URL) => {
    const { pathname } = new URL(input);
    switch (pathname) {
      case "/account/token": return Response.json({ success: true, accessToken: "test-token" });
      case "/station/latest": return Response.json({ success: true, lastUpdateTime, batterySOC: 42, generationPower: 500 });
      case "/station/history": return Response.json({ success: true, stationDataItems: [{ year: 2026, month: 10, day: 25, generationValue: 1 }] });
      default: return Response.json({ success: true });
    }
  });
}

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("building deployment access", () => {
  it("lets visitors read building data while operator access remains protected", async () => {
    const { sqlite, req, login } = await fixture();
    const session = await req("/api/session");
    expect(await session.json()).toEqual({ authed: true, role: "public", building: true });
    expect(session.headers.get("Set-Cookie")).toBeNull();
    expect((await req("/api/_health")).status).toBe(401);
    const operator = await login();
    const initial = await req("/api/building/status");
    expect(initial.headers.get("Cache-Control")).toBe("no-store");
    expect(await initial.json()).toEqual({ reading: null });
    sqlite.prepare("INSERT INTO daily (day, gen, use) VALUES ('2025-11-01', 3, 8)").run();
    const history = await req("/api/history?range=month&date=2025-11-01&station=42");
    expect(history.status).toBe(200);
    expect(await history.json()).toMatchObject({ points: [{ day: "2025-11-01", use: 8 }] });
    for (const path of ["/api/device", "/api/station", "/api/stations", "/api/latest", "/api/settings", "/api/export", "/api/_poll"]) {
      expect((await req(path)).status).toBe(401);
    }
    for (const path of ["/api/history?station=43", "/api/history?station=42&station=43"]) {
      expect((await req(path)).status).toBe(403);
    }
    expect((await req("/api/settings", undefined, "POST", { rate: 5 })).status).toBe(401);
    const saved = await req("/api/settings", operator, "POST", { rate: 5, tariffCurrency: "UAH" });
    expect(saved.status).toBe(200);
    expect(saved.headers.get("Cache-Control")).toBe("no-store");
    expect(await saved.json()).toMatchObject({ settings: { rate: 5, tariffCurrency: "UAH" } });
    expect((await req("/api/_logout_all", operator, "POST")).status).toBe(200);
    expect((await req("/api/settings", operator)).status).toBe(401);
    expect(await (await req("/api/session", operator)).json()).toMatchObject({ role: "public" });
    expect((await req("/api/building/status", operator)).status).toBe(200);
  });

  it.each([["APP_PIN", ""], ["APP_PIN", "1234"], ["SESSION_SECRET", ""]])("disables operator login with invalid %s (%j) without blocking public reads", async (key, value) => {
    const { req, env } = await fixture({ [key]: value });
    const response = await req("/api/login", undefined, "POST", { pin: env.APP_PIN });
    expect(response.status).toBe(503);
    expect(response.headers.get("Set-Cookie")).toBeNull();
    expect((await req("/api/building/status")).status).toBe(200);
    expect((await req("/api/settings")).status).toBe(401);
  });

  it("serves public history and lifetime totals without contacting Deye", async () => {
    const upstream = vi.fn(async () => { throw new Error("unexpected upstream request"); });
    vi.stubGlobal("fetch", upstream);
    const { sqlite, req } = await fixture();
    expect((await req("/api/building/status")).ok).toBe(true);
    sqlite.prepare("INSERT INTO daily (day, gen, use) VALUES ('2025-11-01', 3, 8)").run();

    const history = await req("/api/history?range=day&date=2025-11-01");
    expect(history.status).toBe(200);
    expect(await history.json()).toMatchObject({ points: [] });
    const totals = await req("/api/totals");
    expect(totals.status).toBe(200);
    expect(await totals.json()).toMatchObject({ days: 1, gen: 3, use: 8 });
    expect(upstream).not.toHaveBeenCalled();
  });

  it("rejects another station's or time zone's database", async () => {
    const { DB, sqlite, req } = await fixture();
    await req("/api/session");
    sqlite.prepare("INSERT INTO daily (day, gen) VALUES ('2025-01-01', 1)").run();
    await expect(ensureBuildingDatabase(DB, "42", "Europe/Kyiv")).rejects.toThrow("dedicated");
    expect((await req("/api/building/status")).status).toBe(500);
    sqlite.prepare("DELETE FROM daily").run();
    await ensureBuildingDatabase(DB, "42", "Europe/Kyiv");
    await expect(ensureBuildingDatabase(DB, "43", "Europe/Kyiv")).rejects.toThrow("dedicated");
    await expect(ensureBuildingDatabase(DB, "42", "UTC")).rejects.toThrow("dedicated");
  });

  it("shares the station snapshot and ignores an older poll arriving later", async () => {
    const { DB, req } = await fixture();
    await req("/api/session");
    const now = Math.floor(Date.now() / 1000);
    const reading = { observedAt: now - 60, soc: 0, socKnown: true, battPower: 500, usePower: 1500 };
    await storeBuildingReading(DB, "42", reading, now)!.run();
    await storeBuildingReading(DB, "42", { ...reading, soc: 40, observedAt: now - 120 }, now)!.run();
    expect(await readBuildingReading(DB, "43")).toBeNull();
    expect(await (await req("/api/building/status")).json()).toEqual({ reading });
  });

  it("keeps an old first reading available to residents without inserting it into history", async () => {
    const now = Date.parse("2026-10-24T21:00:00Z");
    const observedAt = now / 1000 - 3600;
    vi.spyOn(Date, "now").mockReturnValue(now);
    stubDeye(observedAt);
    const { sqlite, req, login } = await fixture();
    const operator = await login();

    expect((await req("/api/_poll", operator)).status).toBe(200);
    expect(await (await req("/api/building/status")).json()).toMatchObject({ reading: { observedAt, soc: 42 } });
    expect(sqlite.prepare("SELECT ts FROM samples").all()).toEqual([]);
  });

  it.each([null, 2])("uses the Deye time at Kyiv midnight and preserves earlier sample totals (%s)", async (genToday) => {
    vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-10-24T21:00:00Z"));
    const measured = Date.parse("2026-10-24T20:58:08Z");
    stubDeye(measured);
    const { sqlite, req, login } = await fixture();
    const operator = await login();
    await req("/api/building/status");
    sqlite.prepare("INSERT INTO daily (day, gen) VALUES ('2026-10-24', 2)").run();
    const sampleTs = Date.parse("2026-10-24T20:58:00Z") / 1000;
    if (genToday != null) sqlite.prepare("INSERT INTO samples (ts, gen_today) VALUES (?, ?)").run(sampleTs, genToday);

    const response = await req("/api/_poll", operator);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ updatedAt: measured / 1000, observedAt: measured / 1000 });
    expect(sqlite.prepare("SELECT ts, gen_today FROM samples").all()).toEqual([{ ts: sampleTs, gen_today: genToday }]);
    expect(sqlite.prepare("SELECT day, gen, peak_ts FROM daily ORDER BY day").all()).toEqual([
      { day: "2026-10-24", gen: 2, peak_ts: sampleTs },
      { day: "2026-10-25", gen: 1, peak_ts: null },
    ]);
  });

  it("disables the legacy push paths in building mode", async () => {
    const { env } = await fixture();
    expect(alertsConfigured({ ...env, ALERT_WEBHOOK_URL: "https://test.invalid" })).toBe(false);
    expect(alertsConfigured({ ...env, BUILDING_MODE: "0", ALERT_WEBHOOK_URL: "https://test.invalid" })).toBe(true);
  });
});
