import { afterEach, describe, expect, it, vi } from "vitest";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { ensureBuildingDatabase, readBuildingReading, storeBuildingReading } from "../buildingTelemetry";
import { gridVoltage } from "../buildingPower";
import { snapshotStatement } from "../device";
import { bumpHistoryRevision } from "../historySync";

async function fixture(overrides: Record<string, string> = {}) {
  vi.resetModules();
  const sqlite = new DatabaseSync(":memory:");
  const reads = { rows: 0 };
  const DB = {
    prepare(sql: string) {
      const bind = (...args: SQLInputValue[]) => ({
        bind,
        async first() { const row = sqlite.prepare(sql).get(...args) ?? null; reads.rows += row ? 1 : 0; return row; },
        async all() { const results = sqlite.prepare(sql).all(...args); reads.rows += results.length; return { results }; },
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
    DEYE_EMAIL: "", DEYE_PASSWORD: "", SITE_TIME_ZONE: "Europe/Kyiv" as const,
    APP_PIN: "84261576", SESSION_SECRET: "test-only-session-secret-used-by-sqlite-fixture",
    DEYE_STATION_ID: "42", ...overrides,
  };
  const req = (path: string, cookie?: string, method = "GET", data?: unknown, headers?: Record<string, string>) => worker.fetch(new Request(`https://test.invalid${path}`, {
    method,
    headers: { ...(cookie && { cookie }), ...(data !== undefined && { "content-type": "application/json" }), ...headers },
    body: data === undefined ? undefined : JSON.stringify(data),
  }), env, { waitUntil() {}, passThroughOnException() {}, props: {} });
  async function cron() {
    const work: Promise<unknown>[] = [];
    worker.scheduled({ cron: "*/2 * * * *", scheduledTime: Date.now(), noRetry() {} }, env,
      { waitUntil(promise: Promise<unknown>) { work.push(promise); } } as ExecutionContext);
    await Promise.all(work);
  }
  async function login() {
    const response = await req("/api/login", undefined, "POST", { pin: env.APP_PIN });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ session: { building: true, role: "operator" } });
    return response.headers.get("Set-Cookie")!.split(";")[0];
  }
  return { sqlite, DB, env, req, login, cron, reads };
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
  it("runs the private Telegram webhook and sends scheduled alerts only to configured users", async () => {
    const { cron, req } = await fixture({
      TELEGRAM_BUILDING_BOT_TOKEN: "123:TEST_TOKEN", TELEGRAM_BUILDING_WEBHOOK_SECRET: "test_secret", TELEGRAM_ALERT_USER_IDS: "456",
    });
    let at = Date.parse("2026-12-19T12:00:00Z");
    let charge = 80;
    vi.spyOn(Date, "now").mockImplementation(() => at);
    const send = vi.fn();
    const bot = { id: 123, is_bot: true, first_name: "Deye", username: "test_bot" };
    vi.stubGlobal("fetch", async (input: string | URL, options: RequestInit) => {
      const { hostname, pathname } = new URL(input);
      if (hostname === "api.telegram.org") {
        if (pathname.endsWith("/getMe")) return Response.json({ ok: true, result: bot });
        if (pathname.endsWith("/sendMessage")) {
          send(JSON.parse(String(options.body)));
          return Response.json({ ok: true, result: { message_id: 1 } });
        }
      }
      switch (pathname) {
        case "/account/token": return Response.json({ success: true, accessToken: "d-test-token" });
        case "/station/latest": return Response.json({ success: true, lastUpdateTime: at / 1000, batterySOC: charge });
        case "/station/device": return Response.json({ success: true, deviceListItems: [] });
        case "/station/history": return Response.json({ success: true, stationDataItems: [] });
        default: throw new Error(`Unexpected test request to ${hostname}`);
      }
    });

    await cron();
    expect(send).not.toHaveBeenCalled();
    at += 300_000;
    charge = 18;
    await cron();
    expect(send).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ chat_id: "456", text: expect.stringContaining("Низький заряд акумулятора") }));

    const chat = { id: 789, type: "private", first_name: "Олена" };
    const update = { update_id: 1, message: {
      message_id: 2, from: { ...chat, is_bot: false }, chat, date: at / 1000, text: "/start",
      entities: [{ type: "bot_command", offset: 0, length: 6 }],
    } };
    const endpoint = "/api/telegram/building";
    expect((await req(endpoint, undefined, "POST", update)).status).toBe(401);
    expect((await req(endpoint, undefined, "POST", update, { "X-Telegram-Bot-Api-Secret-Token": "test_secret" })).status).toBe(200);
    expect(send).toHaveBeenCalledTimes(2);
    expect(send).toHaveBeenLastCalledWith(expect.objectContaining({ chat_id: 789, text: expect.stringContaining("Заряд акумулятора · 18%") }));
  });

  function stubBuilding(clock: () => number, grid: () => { v: string; batt: number }, calls: string[] = []) {
    vi.stubGlobal("fetch", async (input: string | URL) => {
      const { pathname } = new URL(input);
      calls.push(pathname);
      const at = clock() / 1000 - 30, { v, batt } = grid();
      switch (pathname) {
        case "/account/token": return Response.json({ success: true, accessToken: "test-token" });
        case "/station/latest": return Response.json({ success: true, lastUpdateTime: at, batterySOC: 80, batteryPower: batt, consumptionPower: 1500, wirePower: v === "0" ? 0 : 2300 });
        case "/station/history": return Response.json({ success: true, stationDataItems: [] });
        case "/station/device": return Response.json({ success: true, deviceListItems: [{ deviceSn: "INV1", deviceType: "INVERTER", connectStatus: 1 }] });
        case "/device/latest": return Response.json({ success: true, deviceDataList: [{ deviceSn: "INV1", deviceState: 1, collectionTime: at, dataList: [{ key: "GridVoltageL1", value: v, unit: "V" }] }] });
        case "/station/alertList": return Response.json({ success: true, stationAlertItems: [] });
        case "/config/battery": return Response.json({ success: false, code: "2101042" });
        default: return Response.json({ success: true });
      }
    });
  }

  it("keeps when an outage began while it outlasts the collector's recent window", async () => {
    let clock = Date.parse("2026-12-19T08:00:00Z"), v = "231", batt = -800;
    vi.spyOn(Date, "now").mockImplementation(() => clock);
    stubBuilding(() => clock, () => ({ v, batt }));
    const { cron, req } = await fixture();
    await cron();
    clock += 120_000; v = "0"; batt = 1500;
    const began = Math.floor((clock / 1000 - 30) / 60) * 60;
    for (let i = 0; i < 100; i++) { await cron(); clock += 120_000; }

    const { power } = await (await req("/api/building/status")).json() as { power: { on: boolean; since: number } };
    expect(power).toMatchObject({ on: false, since: began });
  });

  it("asks Deye for battery settings at most once a day, even when it refuses", async () => {
    let clock = Date.parse("2026-12-19T08:00:00Z");
    vi.spyOn(Date, "now").mockImplementation(() => clock);
    const calls: string[] = [];
    stubBuilding(() => clock, () => ({ v: "231", batt: -800 }), calls);
    const { cron } = await fixture();
    for (let i = 0; i < 30; i++) { await cron(); clock += 120_000; }
    expect(calls.filter((p) => p === "/config/battery")).toHaveLength(1);
  });

  it("reads a bounded number of rows per tick however much history is stored", async () => {
    let clock = Date.parse("2026-12-19T08:00:00Z");
    vi.spyOn(Date, "now").mockImplementation(() => clock);
    stubBuilding(() => clock, () => ({ v: "231", batt: -800 }));
    const { cron, sqlite, reads } = await fixture();
    await cron();
    const insert = sqlite.prepare("INSERT OR IGNORE INTO samples (ts, use_power, grid_power, batt_power, soc, grid_v) VALUES (?,?,?,?,?,?)");
    for (let ts = clock / 1000 - 3 * 86400; ts < clock / 1000 - 600; ts += 120) insert.run(Math.floor(ts / 60) * 60, 1500, 2300, -800, 80, 231);
    clock += 120_000;
    await cron();
    const perTick: number[] = [];
    for (let i = 0; i < 10; i++) {
      clock += 120_000;
      reads.rows = 0;
      await cron();
      perTick.push(reads.rows);
    }
    // Only the six-hourly battery analysis reads more than the recent window.
    expect(perTick.filter((rows) => rows >= 100)).toHaveLength(1);
  });

  it("sends only the newer samples of a day the page already holds, and all of it after an import", async () => {
    vi.stubGlobal("fetch", async () => { throw new Error("unexpected upstream request"); });
    const { sqlite, DB, req } = await fixture();
    await req("/api/building/status");
    const day = "2026-12-19", t0 = Date.parse(`${day}T08:00:00+02:00`) / 1000;
    for (const ts of [t0, t0 + 120, t0 + 240]) sqlite.prepare("INSERT INTO samples (ts, use_power) VALUES (?, 1500)").run(ts);
    sqlite.prepare("INSERT INTO daily (day, use) VALUES (?, 4)").run(day);
    type Status = { reading: unknown; day: { full: boolean; rev: string; points: { ts: number }[]; totals: { use: number } } };
    const status = async (query: string) => (await (await req(`/api/building/status?day=${day}${query}`)).json()) as Status;

    const first = await status("");
    expect(first).toHaveProperty("reading");
    expect(first.day).toMatchObject({ full: true, rev: "0", totals: { use: 4 } });
    expect(first.day.points.map((p) => p.ts)).toEqual([t0, t0 + 120, t0 + 240]);
    const next = await status(`&after=${t0 + 240}&rev=0`);
    expect(next.day).toMatchObject({ full: false, points: [{ ts: t0 + 240 }] });

    await bumpHistoryRevision(DB);
    const reloaded = await status(`&after=${t0 + 240}&rev=0`);
    expect(reloaded.day).toMatchObject({ full: true, rev: "1" });
    expect(reloaded.day.points).toHaveLength(3);
    expect((await req(`/api/building/status?day=${day}&after=soon`)).status).toBe(400);
    expect(await (await req("/api/building/status")).json()).not.toHaveProperty("day");
  });

  it("makes pages reload the day when a reading lands before the newest stored one", async () => {
    const clock = Date.parse("2026-12-19T08:00:00Z");
    vi.spyOn(Date, "now").mockReturnValue(clock);
    stubDeye(clock / 1000 - 240);
    const { cron, sqlite, req } = await fixture();
    await req("/api/building/status");
    sqlite.prepare("INSERT INTO samples (ts, use_power) VALUES (?, 1500)").run(clock / 1000 - 60);
    await cron();
    expect(sqlite.prepare("SELECT v FROM meta WHERE k='history_rev'").get()).toEqual({ v: "1" });
  });

  it("recomputes outage minutes and the summary after an operator purge", async () => {
    vi.stubGlobal("fetch", async () => { throw new Error("unexpected upstream request"); });
    const now = Date.parse("2026-12-19T12:00:00Z");
    vi.spyOn(Date, "now").mockReturnValue(now);
    const { sqlite, req, login } = await fixture();
    const operator = await login();
    await req("/api/building/status");
    const day = "2026-12-19", start = Date.parse(`${day}T00:00:00+02:00`) / 1000;
    sqlite.prepare("INSERT INTO daily (day, outage_min, known_min) VALUES (?, 60, 60)").run(day);
    for (let ts = start + 3600; ts < start + 7200; ts += 120) sqlite.prepare("INSERT INTO samples (ts, grid_v, batt_power) VALUES (?, 0, 1500)").run(ts);

    const purge = await req(`/api/_purge?from=${start}&to=${start + 86400}&confirm=1`, operator, "POST");
    expect(purge.status).toBe(200);
    expect(sqlite.prepare("SELECT outage_min, known_min FROM daily WHERE day=?").get(day)).toEqual({ outage_min: 0, known_min: 0 });
    expect(sqlite.prepare("SELECT v FROM meta WHERE k='history_rev'").get()).toEqual({ v: "1" });
    expect(await (await req("/api/building/status")).json()).toMatchObject({ power: { on: null, since: null } });
  });

  it("keeps an empty voltage sample distinct from a measured zero", () => {
    expect(gridVoltage([{ key: "GridVoltageL1", value: " " }])).toBeNull();
    expect(gridVoltage([{ key: "GridVoltageL1", value: "0" }])).toBe(0);
  });

  it("makes older imported outage coverage visible in the public month view", async () => {
    const { req, login } = await fixture();
    vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-12-19T12:00:00Z"));
    const at = Date.parse("2026-12-16T10:00:00+02:00") / 1000;
    vi.stubGlobal("fetch", async (input: string | URL, options: RequestInit) => {
      const { pathname } = new URL(input);
      if (pathname === "/account/token") return Response.json({ success: true, accessToken: "test-token" });
      if (pathname !== "/station/history") throw new Error(`Unexpected path ${pathname}`);
      const { granularity } = JSON.parse(String(options.body));
      const stationDataItems = granularity === 1 ? [
        { timeStamp: at, wirePower: 0, batteryPower: 600 },
        { timeStamp: at + 300, wirePower: 600, batteryPower: 0 },
        { timeStamp: at + 600, wirePower: 600, batteryPower: 0 },
      ] : [{ year: 2026, month: 12, day: 16, consumptionValue: 3 }];
      return Response.json({ success: true, stationDataItems });
    });

    const response = await req("/api/_backfill?from=2026-12-16&to=2026-12-16", await login(), "POST");
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ samplesWritten: 3, daysWritten: 1 });
    const history = await req("/api/history?range=month&date=2026-12-16");
    expect(await history.json()).toMatchObject({ points: [{ day: "2026-12-16", use: 3, outage_min: 5, known_min: 20 }] });
  });

  it("lets visitors read building data while operator access remains protected", async () => {
    const { sqlite, req, login } = await fixture();
    const session = await req("/api/session");
    expect(await session.json()).toEqual({ authed: true, role: "public", building: true });
    expect(session.headers.get("Set-Cookie")).toBeNull();
    expect((await req("/api/_health")).status).toBe(401);
    const operator = await login();
    const initial = await req("/api/building/status");
    expect(initial.headers.get("Cache-Control")).toBe("no-store");
    expect(await initial.json()).toMatchObject({ reading: null, power: null, battery: { capKwh: null, floorSoc: null }, lowSoc: 20 });
    sqlite.prepare("INSERT INTO daily (day, gen, use) VALUES ('2025-11-01', 3, 8)").run();
    const history = await req("/api/history?range=month&date=2025-11-01&station=42");
    expect(history.status).toBe(200);
    expect(await history.json()).toMatchObject({ points: [{ day: "2025-11-01", use: 8 }] });
    for (const path of ["/api/device", "/api/settings", "/api/building/events", "/api/_poll"]) {
      expect((await req(path)).status).toBe(401);
    }
    for (const path of ["/api/history?station=43", "/api/history?station=42&station=43"]) {
      expect((await req(path)).status).toBe(403);
    }
    expect((await req("/api/settings", undefined, "POST", { rate: 5 })).status).toBe(401);
    expect((await req("/api/settings", operator, "POST", { lowSoc: 2 })).status).toBe(400);
    const saved = await req("/api/settings", operator, "POST", { rate: 5, lowSoc: 25, capKwh: "" });
    expect(saved.status).toBe(200);
    expect(saved.headers.get("Cache-Control")).toBe("no-store");
    expect(await saved.json()).toEqual({ ok: true, settings: { rate: 5, lowSoc: 25, capKwh: null } });
    expect(await (await req("/api/building/status")).json()).toMatchObject({ lowSoc: 25 });
    expect((await req("/api/_logout_all", operator, "POST")).status).toBe(200);
    expect((await req("/api/settings", operator)).status).toBe(401);
    expect(await (await req("/api/session", operator)).json()).toMatchObject({ role: "public" });
    expect((await req("/api/building/status", operator)).status).toBe(200);
  });

  it("does not serve obsolete API routes even to a signed-in operator", async () => {
    const { req, login } = await fixture();
    const operator = await login();
    const upstream = vi.fn(async () => Response.json({ success: true }));
    vi.stubGlobal("fetch", upstream);
    for (const route of ["latest", "stations", "station", "_debug", "_hist"]) {
      expect((await req(`/api/${route}`, operator)).status, route).toBe(404);
    }
    expect(upstream).not.toHaveBeenCalled();
  });

  it.each([["APP_PIN", ""], ["APP_PIN", "1234"], ["SESSION_SECRET", ""]])("disables operator login with invalid %s (%j) without blocking public reads", async (key, value) => {
    const { req, env } = await fixture({ [key]: value });
    const response = await req("/api/login", undefined, "POST", { pin: env.APP_PIN });
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ error: "operator_not_configured" });
    expect(response.headers.get("Set-Cookie")).toBeNull();
    expect((await req("/api/building/status")).status).toBe(200);
    expect((await req("/api/settings")).status).toBe(401);
  });

  it("serves public history with outage minutes without contacting Deye", async () => {
    const upstream = vi.fn(async () => { throw new Error("unexpected upstream request"); });
    vi.stubGlobal("fetch", upstream);
    const { sqlite, req } = await fixture();
    expect((await req("/api/building/status")).ok).toBe(true);
    sqlite.prepare("INSERT INTO daily (day, use, discharge, outage_min, known_min) VALUES ('2025-11-01', 8, 2, 95, 1440)").run();

    const day = await req("/api/history?range=day&date=2025-11-01");
    expect(day.status).toBe(200);
    expect(await day.json()).toMatchObject({ points: [] });
    expect(await (await req("/api/history?range=month&date=2025-11-01")).json()).toMatchObject({ points: [{ day: "2025-11-01", use: 8, discharge: 2, outage_min: 95, known_min: 1440 }] });
    expect(await (await req("/api/history?range=year&date=2025-11-01")).json()).toMatchObject({ points: [{ month: "2025-11", use: 8, outage_min: 95, days: 1 }] });
    expect((await req("/api/totals")).status).toBe(401);
    expect(upstream).not.toHaveBeenCalled();
  });

  it("uses stored history and device snapshots for operators even when Deye is unreachable", async () => {
    const { sqlite, req, login } = await fixture();
    const operator = await login();
    const upstream = vi.fn(async () => { throw new Error("unexpected upstream request"); });
    vi.stubGlobal("fetch", upstream);
    const snapshot = { sn: "INV1", collectionTime: 1_790_000_000, dataList: [] };
    expect(await (await req("/api/device", operator)).json()).toBeNull();
    sqlite.prepare("INSERT INTO meta (k,v) VALUES ('device_cache',?)").run(JSON.stringify({ _at: 1, data: snapshot }));
    sqlite.prepare("INSERT INTO daily (day, use, buy) VALUES ('2025-11-01', 8, 4)").run();
    expect(await (await req("/api/device", operator)).json()).toEqual(snapshot);
    expect(await (await req("/api/history?range=day&date=2025-11-01", operator)).json())
      .toMatchObject({ source: "d1", points: [], totals: { use: 8, buy: 4 } });
    expect(await (await req("/api/history?range=year&date=2025-01-01", operator)).json())
      .toMatchObject({ source: "d1", points: [{ month: "2025-11", use: 8 }] });
    expect(await (await req("/api/history?range=month&date=2024-01-01", operator)).json())
      .toMatchObject({ source: "d1", points: [] });
    expect(upstream).not.toHaveBeenCalled();
    expect(sqlite.prepare("SELECT v FROM meta WHERE k='device_cache'").get()).toEqual({ v: JSON.stringify({ _at: 1, data: snapshot }) });
  });

  it("keeps an already recorded historical day available to the operator without publishing the old cache", async () => {
    const { sqlite, req, login } = await fixture();
    const operator = await login();
    const day = "2025-11-01";
    const ts = Date.parse(`${day}T08:00:00+02:00`) / 1000;
    sqlite.prepare("INSERT INTO meta (k,v) VALUES (?,?)").run(`hist_v3_day_${day}`, JSON.stringify({ data: {
      date: day, source: "deye", points: [{ ts, use_power: 1400 }, { ts: ts + 86400, use_power: 500 }],
      totals: { use: 10, buy: 5 },
    } }));
    const path = `/api/history?range=day&date=${day}`;
    expect(await (await req(path)).json()).toMatchObject({ points: [], totals: null });
    expect(await (await req(path, operator)).json()).toMatchObject({ points: [{ ts, use_power: 1400 }], totals: { use: 10, buy: 5 } });
    sqlite.prepare("INSERT INTO samples (ts,use_power) VALUES (?,?)").run(ts, 1500);
    expect(await (await req(path, operator)).json()).toMatchObject({ points: [{ ts, use_power: 1500 }], totals: null });
  });

  it("allows valid device reports to replace a future-dated legacy snapshot", async () => {
    const { DB, sqlite, req, login } = await fixture();
    const operator = await login();
    const now = Math.floor(Date.now() / 1000);
    const snapshot = { sn: "INV1", type: "INVERTER", online: true, dataList: [], collectionTime: now - 30 };
    sqlite.prepare("INSERT INTO meta (k,v) VALUES ('device_cache',?)").run(JSON.stringify({ data: { ...snapshot, collectionTime: (now + 86400) * 1000 } }));
    expect(await (await req("/api/device", operator)).json()).toBeNull();
    await snapshotStatement(DB, snapshot, now).run();
    expect(await (await req("/api/device", operator)).json()).toEqual(snapshot);
  });

  it("uses the fresh station reading when a newer report has only diagnostics", async () => {
    const now = Date.parse("2026-12-19T10:00:00Z");
    const measured = now / 1000 - 7 * 60;
    vi.spyOn(Date, "now").mockReturnValue(now);
    vi.stubGlobal("fetch", async (input: string | URL) => {
      switch (new URL(input).pathname) {
        case "/account/token": return Response.json({ success: true, accessToken: "test-token" });
        case "/station/latest": return Response.json({ success: true, lastUpdateTime: measured, consumptionPower: 1500, batterySOC: 80 });
        case "/station/device": return Response.json({ success: true, deviceListItems: [{ deviceSn: "INV1", deviceType: "INVERTER", connectStatus: 1 }] });
        case "/device/latest": return Response.json({ success: true, deviceDataList: [{ deviceSn: "INV1", deviceState: 1, collectionTime: now / 1000 - 30, dataList: [{ key: "AC Temperature", value: "40" }] }] });
        default: return Response.json({ success: true });
      }
    });
    const { sqlite, req, login } = await fixture();
    expect(await (await req("/api/_poll", await login(), "POST")).json()).toMatchObject({ ok: true, observedAt: measured });
    expect(sqlite.prepare("SELECT use_power,soc FROM samples").get()).toEqual({ use_power: 1500, soc: 80 });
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
    expect(await (await req("/api/building/status")).json()).toMatchObject({ reading });
  });

  it("keeps an old first reading available to residents without inserting it into history", async () => {
    const now = Date.parse("2026-10-24T21:00:00Z");
    const observedAt = now / 1000 - 3600;
    vi.spyOn(Date, "now").mockReturnValue(now);
    stubDeye(observedAt);
    const { sqlite, req, login } = await fixture();
    const operator = await login();

    expect((await req("/api/_poll", operator, "POST")).status).toBe(200);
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

    const response = await req("/api/_poll", operator, "POST");
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true, observedAt: measured / 1000 });
    const again = await req("/api/_poll", operator, "POST");
    expect(again.status).toBe(429);
    expect(Number(again.headers.get("Retry-After"))).toBeGreaterThan(0);
    expect(sqlite.prepare("SELECT ts, gen_today FROM samples").all()).toEqual([{ ts: sampleTs, gen_today: genToday }]);
    expect(sqlite.prepare("SELECT day, gen, peak_ts FROM daily ORDER BY day").all()).toEqual([
      { day: "2026-10-24", gen: 2, peak_ts: sampleTs },
      { day: "2026-10-25", gen: 1, peak_ts: null },
    ]);
  });

  it("records an outage from the grid voltage and reports when it began", async () => {
    const start = Date.parse("2026-12-19T10:00:00Z");
    let clock = start, gridV = "231", batt = -800;
    vi.spyOn(Date, "now").mockImplementation(() => clock);
    vi.stubGlobal("fetch", async (input: string | URL) => {
      const { pathname } = new URL(input);
      const at = clock / 1000 - 30;
      switch (pathname) {
        case "/account/token": return Response.json({ success: true, accessToken: "test-token" });
        case "/station/latest": return Response.json({ success: true, lastUpdateTime: new Date(at * 1000).toISOString(), batterySOC: 80, batteryPower: batt, consumptionPower: 1500, wirePower: gridV === "0" ? 0 : 2300 });
        case "/station/history": return Response.json({ success: true, stationDataItems: [{ year: 2026, month: 12, day: 19, consumptionValue: 3 }] });
        case "/station/device": return Response.json({ success: true, deviceListItems: [{ deviceSn: "INV1", deviceType: "INVERTER", connectStatus: 1 }] });
        case "/device/latest": return Response.json({ success: true, deviceDataList: [{ deviceSn: "INV1", deviceState: 1, collectionTime: at, dataList: [{ key: "GridVoltageL1", value: gridV, unit: "V" }, { key: "GridVoltageL2", value: gridV, unit: "V" }] }] });
        case "/station/alertList": return Response.json({ success: true, stationAlertItems: [] });
        default: return Response.json({ success: true });
      }
    });
    const { sqlite, req, login } = await fixture();
    const operator = await login();
    const poll = async () => { sqlite.prepare("DELETE FROM meta WHERE k='manual_poll'").run(); expect((await req("/api/_poll", operator, "POST")).status).toBe(200); };
    await poll();
    clock += 5 * 60_000; gridV = "0"; batt = 1500; await poll();
    clock += 5 * 60_000; await poll();
    clock += 5 * 60_000; await poll();

    expect(sqlite.prepare("SELECT grid_v FROM samples ORDER BY ts").all()).toEqual([{ grid_v: 231 }, { grid_v: 0 }, { grid_v: 0 }, { grid_v: 0 }]);
    const status = await (await req("/api/building/status")).json() as { power: { on: boolean; since: number; avgBattW: number }; reading: { gridV: number } };
    expect(status.reading.gridV).toBe(0);
    expect(status.power.on).toBe(false);
    expect(status.power.since).toBe(Math.floor((start + 5 * 60_000) / 1000 / 60) * 60 - 60);
    expect(status.power.avgBattW).toBe(1500);
    const day = sqlite.prepare("SELECT outage_min FROM daily WHERE day='2026-12-19'").get() as { outage_min: number };
    expect(day.outage_min).toBe(11); // from the first sample without mains until now
    const events = await (await req("/api/building/events", operator)).json() as { events: { kind: string }[] };
    expect(events.events.map((e) => e.kind)).toEqual(["lost"]);
  });
});
