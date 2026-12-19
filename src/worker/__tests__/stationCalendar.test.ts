import { afterEach, describe, expect, it, vi } from "vitest";
import { KYIV } from "../../shared/siteTime";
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
  const env = { DB, SITE_TIME_ZONE: KYIV, DEYE_STATION_ID: "42", ...settings };
  const get = (path: string) => worker.fetch(new Request(`https://test.invalid/api${path}`), env as any, { waitUntil() {} } as any);
  expect((await get("/building/status")).ok).toBe(true);
  return { db, get };
}

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("Worker station calendar", () => {
  it("returns both repeated-hour samples in history and excludes neighboring days", async () => {
    vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-10-24T21:05:00Z"));
    const { db, get } = await fixture();
    const insert = db.prepare("INSERT INTO samples (ts, soc) VALUES (?, 10)");
    const included = ["2026-10-24T21:00:00Z", "2026-10-25T00:30:00Z", "2026-10-25T01:30:00Z", "2026-10-25T21:55:00Z"];
    for (const iso of ["2026-10-24T20:55:00Z", ...included, "2026-10-25T22:00:00Z"]) insert.run(seconds(iso));

    const history = await (await get("/history")).json() as { date: string; points: { ts: number }[] };
    expect(history.date).toBe("2026-10-25");
    expect(history.points.map((p) => p.ts)).toEqual(included.map(seconds));

  });

});
