import { runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { dayAt } from "../../../shared/siteTime";
import { BUILD_HEADER } from "../../../shared/build";
import { call, PIN, signIn, stationStub } from "../../../../test/support/worker";
import type { Station } from "../Station";
import type { Sql } from "../sql";

const login = (pin: string, address: string) =>
  call("/api/login", { method: "POST", headers: { "Content-Type": "application/json", "CF-Connecting-IP": address }, body: JSON.stringify({ pin }) });

describe("public API", () => {
  it("answers status with the part of today the page lacks", async () => {
    const date = dayAt(Date.now() / 1000, "Europe/Kyiv"), after = Math.floor(Date.now() / 1000);
    const res = await call(`/api/status?v=2&date=${date}&after=${after}`);
    expect(res.headers.get(BUILD_HEADER)).toBe("test");
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(await res.json()).toMatchObject({ t: "sync", day: { date, since: after } });
  });

  it("answers a stored day as a whole-day patch", async () => {
    const res = await call("/api/history?range=day&date=2026-01-01");
    expect(await res.json()).toMatchObject({ date: "2026-01-01", since: null, samples: { dt: [] } });
    expect((await call("/api/history?range=day&date=2026-02-30")).status).toBe(400);
  });

  it("answers 404, not 401, for paths it does not have", async () => {
    expect((await call("/api/session")).status).toBe(404);
    expect((await call("/api/nothing", { method: "POST" })).status).toBe(404);
  });

  it("refuses operator data without a session", async () => {
    expect((await call("/api/device")).status).toBe(401);
    expect((await call("/api/settings", { method: "POST", body: "{}" })).status).toBe(401);
  });
});

describe("operator session", () => {
  it("signs in with the PIN and reads operator data", async () => {
    const cookie = await signIn();
    expect(cookie).toMatch(/^deye_auth=\d+\.\d+\.[0-9a-f]{64}$/);
    expect((await call("/api/settings", { headers: { Cookie: cookie } })).status).toBe(200);
  });

  it("holds a guessing address without holding the operator", async () => {
    for (let i = 0; i < 4; i++) expect((await login("000000", "198.51.100.7")).status).toBe(401);
    const held = await login(PIN, "198.51.100.7");
    expect(held.status).toBe(429);
    expect(Number(held.headers.get("Retry-After"))).toBeGreaterThan(0);
    expect((await login(PIN, "203.0.113.9")).status).toBe(200);
  });

  it("asks for inverter history only by a real serial", async () => {
    const cookie = await signIn();
    const history = (sn: string) => call(`/api/device/history?sn=${encodeURIComponent(sn)}&keys=BatteryVoltage`, { headers: { Cookie: cookie } }).then((r) => r.status);
    expect(await history("MOCK000001")).toBe(200);
    expect(await history("../../x")).toBe(400);
    expect(await history("A".repeat(65))).toBe(400);
  });

  it("refuses an import larger than 16 MB", async () => {
    const cookie = await signIn();
    const body = "x".repeat(16 * 1024 * 1024 + 1);
    const res = await call("/api/_import?table=daily", { method: "POST", headers: { Cookie: cookie }, body });
    expect(res.status).toBe(413);
  });

  it("signs every device out", async () => {
    const cookie = await signIn();
    expect((await call("/api/_logout_all", { method: "POST", headers: { Cookie: cookie } })).status).toBe(200);
    expect((await call("/api/settings", { headers: { Cookie: cookie } })).status).toBe(401);
  });
});

describe("Telegram webhook", () => {
  it("is checked for its secret by the Worker", async () => {
    const hook = (secret?: string) => call("/api/telegram/building", { method: "POST", body: "{}", headers: secret ? { "X-Telegram-Bot-Api-Secret-Token": secret } : {} });
    expect((await hook()).status).toBe(404);
    expect((await hook("wrong")).status).toBe(404);
    expect((await hook("hook-secret")).status).toBe(200);
  });
});

describe("monitoring", () => {
  it("answers ping 200 while collection works and 503 with the kinds when it stopped", async () => {
    await runDurableObjectAlarm(stationStub());
    expect(await (await call("/api/ping")).json()).toEqual({ ok: true, problems: [] });
    await runInDurableObject(stationStub(), (s: Station) => {
      const sql = (s as unknown as { sql: Sql }).sql, t = Math.floor(Date.now() / 1000);
      sql.run("UPDATE station SET created_at = ?", t - 86_400);
      sql.run("UPDATE health SET last_poll_ok = ?, last_error = 'Deye HTTP 502', last_error_at = ?", t - 900, t - 600);
    });
    const res = await call("/api/ping");
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ ok: false, problems: ["collection", "stalled"] });
  });

  it("tells the operator the problems and whether alerts can reach anyone", async () => {
    const cookie = await signIn();
    await runDurableObjectAlarm(stationStub());
    const res = await call("/api/_health", { headers: { Cookie: cookie } });
    expect(await res.json()).toMatchObject({ ok: true, problems: [], build: "test", alerts: { recipients: 0, bot: true } });
  });
});
