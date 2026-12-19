import { afterEach, describe, expect, it, vi } from "vitest";
import { KYIV } from "../../lib/siteTime";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { readFileSync } from "node:fs";

const seconds = (iso: string) => Date.parse(iso) / 1000;

async function fixture(settings: Record<string, string> = {}) {
  vi.resetModules();
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync(new URL("../../../schema.sql", import.meta.url), "utf8"));
  const DB = {
    prepare(sql: string) {
      const bind = (...values: SQLInputValue[]): any => ({
        bind,
        async first() { return db.prepare(sql).get(...values) ?? null; },
        async all() { return { results: db.prepare(sql).all(...values) }; },
        async run() { return { meta: db.prepare(sql).run(...values) }; },
      });
      return bind();
    },
  };
  const worker = (await import("../index")).default;
  const env = { DB, SITE_TIME_ZONE: KYIV, ...settings };
  const get = (path: string) => worker.fetch(new Request(`https://test.invalid/api${path}`), env as any, { waitUntil() {} } as any);
  return { db, get };
}

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("Worker station calendar", () => {
  it("returns both repeated-hour samples in history and CSV and excludes neighboring days", async () => {
    vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-10-24T21:05:00Z"));
    const { db, get } = await fixture();
    const insert = db.prepare("INSERT INTO samples (ts, soc) VALUES (?, 10)");
    const included = ["2026-10-24T21:00:00Z", "2026-10-25T00:30:00Z", "2026-10-25T01:30:00Z", "2026-10-25T21:55:00Z"];
    for (const iso of ["2026-10-24T20:55:00Z", ...included, "2026-10-25T22:00:00Z"]) insert.run(seconds(iso));

    const history = await (await get("/history")).json() as { date: string; points: { ts: number }[] };
    expect(history.date).toBe("2026-10-25");
    expect(history.points.map((p) => p.ts)).toEqual(included.map(seconds));

    const csv = await (await get("/export?range=day")).text();
    expect(csv).toContain("time (Europe/Kyiv),unix_ts");
    expect(csv).toContain(`2026-10-25 03:30:00,${seconds(included[1])},`);
    expect(csv).toContain(`2026-10-25 03:30:00,${seconds(included[2])},`);
    expect(csv.trim().split("\r\n")).toHaveLength(5);
  });

  it("requests Open-Meteo using Kyiv day labels and serves hourly instants through the autumn fold", async () => {
    vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-10-25T00:00:00Z"));
    const forecast = {
      utc_offset_seconds: 10800,
      current: { temperature_2m: 11, weather_code: 1 },
      hourly: { time: [seconds("2026-10-25T00:00:00Z"), seconds("2026-10-25T01:00:00Z")], temperature_2m: [10, 11], weather_code: [1, 1], precipitation: [0, 0] },
      daily: { time: [seconds("2026-10-24T21:00:00Z")], temperature_2m_max: [15], temperature_2m_min: [8], weather_code: [1], precipitation_sum: [0], shortwave_radiation_sum: [7] },
    };
    const fetch = vi.fn(async () => Response.json(forecast));
    vi.stubGlobal("fetch", fetch);
    const { get } = await fixture({ WEATHER_LAT: "50.45", WEATHER_LON: "30.52", WEATHER_PLACE: "Київ" });
    const weather = await (await get("/weather")).json() as { source: string; hourly: { time: string }[]; daily: { time: string }[] };
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith(expect.stringContaining("timezone=Europe%2FKyiv&timeformat=unixtime"), expect.anything());
    expect(weather.source).toBe("open-meteo");
    expect(weather.hourly.map((row) => row.time)).toEqual(["2026-10-25T00:00:00.000Z", "2026-10-25T01:00:00.000Z"]);
    expect(weather.daily[0].time).toBe("2026-10-25");
  });

  it("keeps Kyiv weather unavailable when the station has no coordinates", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const { db, get } = await fixture({ DEYE_STATION_ID: "42" });
    db.prepare("INSERT INTO meta (k,v) VALUES ('station_meta2',?)").run(JSON.stringify({ id: 42 }));
    expect(await (await get("/weather")).json()).toEqual({ error: expect.stringContaining("координати") });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("checks forecast accuracy against samples in the Kyiv daylight window after a DST change", async () => {
    vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-03-30T09:00:00Z"));
    const { db, get } = await fixture();
    expect((await get("/session")).ok).toBe(true); // Run the Worker's forecast-log migration.
    db.prepare("INSERT INTO daily (day,gen) VALUES ('2026-03-29', 21)").run();
    db.prepare("INSERT INTO forecast_log (day,predicted,cond) VALUES ('2026-03-29', 20, 1)").run();
    const insert = db.prepare("INSERT INTO samples (ts) VALUES (?)");
    const start = seconds("2026-03-29T03:00:00Z"); // 06:00 Kyiv after the spring change
    for (let i = 0; i < 115; i++) insert.run(start + i * 300);
    const result = await (await get("/forecast/accuracy")).json() as { rows: unknown[] };
    expect(result.rows).toEqual([{ day: "2026-03-29", predicted: 20, actual: 21, cond: 1, incomplete: false }]);
  });
});
