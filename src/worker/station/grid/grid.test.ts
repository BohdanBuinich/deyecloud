import { describe, expect, it } from "vitest";
import { gridMinutes, spans, type Sample } from "../../../shared/power";
import { dayBounds } from "../../../shared/siteTime";
import { gridEvents } from "./events";
import { powerSummary } from "./power";
import { dayGrid, replayGrid } from "./spans";
import type { Sql } from "../storage/sql";
import { station as freshStation } from "../../../../test/support/sql";

const ZONE = "Europe/Kyiv";
const T0 = 1_797_000_000 - (1_797_000_000 % 60);

const on = (ts: number, extra: Partial<Sample> = {}): Sample => ({ ts, use_power: 500, grid_power: 500, batt_power: -100, soc: 80, grid_v: 230, ...extra });
const off = (ts: number, extra: Partial<Sample> = {}): Sample => ({ ts, use_power: 500, grid_power: 0, batt_power: 500, soc: 70, grid_v: 0, ...extra });
const vague = (ts: number): Sample => ({ ts, use_power: 0, grid_power: 0, batt_power: 0, soc: 75, grid_v: null });

function insert(sql: Sql, rows: Sample[]) {
  for (const s of rows) sql.run("INSERT OR REPLACE INTO samples (ts, use_power, grid_power, batt_power, soc, grid_v) VALUES (?, ?, ?, ?, ?, ?)",
    s.ts, s.use_power, s.grid_power, s.batt_power, s.soc, s.grid_v ?? null);
}
const stored = (sql: Sql) => sql.all<{ start: number; end: number; on_grid: number }>("SELECT * FROM grid_spans ORDER BY start")
  .map((r) => ({ from: r.start, to: r.end, on: r.on_grid === 1 }));
const expected = (rows: Sample[], now: number) => spans([...rows].sort((a, b) => a.ts - b.ts), now).filter((s) => s.on != null);

/** Applies samples one at a time the way the alarm does, then returns what is stored. */
function live(sql: Sql, rows: Sample[], lag = 30) {
  for (const s of rows) { insert(sql, [s]); replayGrid(sql, s.ts, s.ts + lag, ZONE); }
}

function random(seed: number, n: number): Sample[] {
  let x = seed;
  const rnd = () => ((x = (x * 1_103_515_245 + 12_345) % 2_147_483_648) / 2_147_483_648);
  const out: Sample[] = [];
  let ts = T0, state = true;
  for (let i = 0; i < n; i++) {
    const r = rnd();
    ts += r < 0.05 ? 60 * Math.floor(11 + rnd() * 30) : 60;
    if (rnd() < 0.03) state = !state;
    const kind = rnd();
    out.push(kind < 0.1 ? vague(ts) : state ? on(ts) : off(ts));
  }
  return out;
}

describe("replayGrid", () => {
  it("extends the last span while the state holds", () => {
    const sql = freshStation();
    live(sql, [on(T0), on(T0 + 60), on(T0 + 120)]);
    expect(stored(sql)).toEqual([{ from: T0, to: T0 + 150, on: true }]);
  });

  it("opens a span when the state changes", () => {
    const sql = freshStation();
    live(sql, [on(T0), off(T0 + 60), off(T0 + 120)]);
    expect(stored(sql)).toEqual([{ from: T0, to: T0 + 60, on: true }, { from: T0 + 60, to: T0 + 150, on: false }]);
  });

  it("leaves a gap longer than ten minutes unknown", () => {
    const sql = freshStation();
    live(sql, [on(T0), on(T0 + 1800)]);
    expect(stored(sql)).toEqual([{ from: T0, to: T0 + 600, on: true }, { from: T0 + 1800, to: T0 + 1830, on: true }]);
  });

  it("carries the previous state over an ambiguous sample", () => {
    const sql = freshStation();
    live(sql, [off(T0), vague(T0 + 60), vague(T0 + 120)]);
    expect(stored(sql)).toEqual([{ from: T0, to: T0 + 150, on: false }]);
  });

  it("splits a span when a late sample arrives", () => {
    const sql = freshStation();
    live(sql, [on(T0), on(T0 + 120)]);
    insert(sql, [off(T0 + 60)]);
    replayGrid(sql, T0 + 60, T0 + 150, ZONE);
    expect(stored(sql)).toEqual(expected([on(T0), off(T0 + 60), on(T0 + 120)], T0 + 150));
  });

  // Three days of minute samples replayed for four seeds: seconds of work, more under a parallel suite.
  it("matches a full replay for random data applied live, with late samples", { timeout: 30_000 }, () => {
    for (const seed of [1, 7, 42, 99]) {
      const rows = random(seed, 3 * 1440);
      const late = rows.filter((_, i) => i % 97 === 50);
      const timely = rows.filter((_, i) => i % 97 !== 50);
      const sql = freshStation();
      live(sql, timely);
      const now = rows[rows.length - 1].ts + 30;
      for (const s of late) { insert(sql, [s]); replayGrid(sql, s.ts, now, ZONE); }
      replayGrid(sql, rows[rows.length - 1].ts, now, ZONE);
      expect(stored(sql)).toEqual(expected(rows, now));
    }
  });

  it("rolls up outage minutes per station day, equal to the reference calculation", () => {
    const rows = random(5, 3 * 1440);
    const sql = freshStation();
    live(sql, rows);
    const now = rows[rows.length - 1].ts + 30;
    const days = sql.all<{ day: string; outage_min: number; known_min: number }>("SELECT day, outage_min, known_min FROM daily ORDER BY day");
    expect(days.length).toBeGreaterThanOrEqual(3);
    for (const d of days) {
      const [from, to] = dayBounds(d.day, ZONE);
      const ref = gridMinutes(spans(rows, now), from, to);
      expect([d.day, d.outage_min, d.known_min]).toEqual([d.day, ref.out, ref.known]);
    }
  });

  it("DST day rollup covers 25 hours", () => {
    const sql = freshStation();
    const [from, to] = dayBounds("2026-10-25", ZONE);
    expect(to - from).toBe(25 * 3600);
    const rows: Sample[] = [];
    for (let ts = from; ts < to; ts += 60) rows.push(ts < from + 3600 ? off(ts) : on(ts));
    rows.push(on(to));
    insert(sql, rows);
    replayGrid(sql, from, to + 30, ZONE);
    expect(sql.one("SELECT outage_min, known_min FROM daily WHERE day = '2026-10-25'")).toEqual({ outage_min: 60, known_min: 1500 });
  });

  it("returns the station days it touched", () => {
    const sql = freshStation();
    const [, end] = dayBounds("2026-12-10", ZONE);
    insert(sql, [on(end - 60), on(end)]);
    expect(replayGrid(sql, end - 60, end + 30, ZONE)).toEqual(["2026-12-10", "2026-12-11"]);
  });
});

describe("powerSummary", () => {
  it("reports the current state and when it began, bridging a short unknown gap", () => {
    const sql = freshStation();
    live(sql, [on(T0), off(T0 + 60), off(T0 + 120), off(T0 + 120 + 1200), off(T0 + 1380)]);
    const p = powerSummary(sql, T0 + 1400, []);
    expect(p).toMatchObject({ on: false, since: T0 + 60, sinceSoc: 70, fault: false, alerts: 0 });
  });

  it("does not bridge a gap longer than thirty minutes", () => {
    const sql = freshStation();
    live(sql, [off(T0), off(T0 + 600 + 2400)]);
    expect(powerSummary(sql, T0 + 3100, []).since).toBe(T0 + 3000);
  });

  it("averages battery power over fifteen minutes and flags faults", () => {
    const sql = freshStation();
    live(sql, [off(T0, { batt_power: 400 }), off(T0 + 60, { batt_power: 600 })]);
    expect(powerSummary(sql, T0 + 90, [{ level: 2 }, { level: 1 }])).toMatchObject({ avgBattW: 500, fault: true, alerts: 2 });
  });

  it("off mains, also gives the high draw of the last hour", () => {
    const sql = freshStation();
    const draws = [800, 900, 1000, 1100, 1200, 1300, 1400, 1500, 1600, 3000];
    live(sql, draws.map((w, i) => off(T0 - 2700 + i * 300, { batt_power: w })));
    const p = powerSummary(sql, T0 + 60, []);
    expect(p.highBattW).toBe(3000);
    expect(p.avgBattW).toBe((1500 + 1600 + 3000) / 3);
  });

  it("on mains, leaves the high draw out", () => {
    const sql = freshStation();
    live(sql, [on(T0), on(T0 + 60)]);
    expect(powerSummary(sql, T0 + 90, []).highBattW).toBeNull();
  });

  it("reads a few spans, not the whole history, to find when the state began", () => {
    const sql = freshStation();
    for (let i = 0; i < 300; i++) sql.run("INSERT INTO grid_spans (start, end, on_grid) VALUES (?, ?, ?)", T0 + i * 7200, T0 + i * 7200 + 3600, i % 2);
    const before = sql.usage().rowsRead;
    const p = powerSummary(sql, T0 + 300 * 7200, []);
    expect(p.since).toBe(T0 + 299 * 7200);
    expect(sql.usage().rowsRead - before).toBeLessThan(40);
  });

  it("knows nothing before any sample", () => {
    expect(powerSummary(freshStation(), T0, [])).toMatchObject({ on: null, since: null, avgBattW: null });
  });
});

describe("dayGrid and gridEvents", () => {
  it("clips spans to the day", () => {
    const sql = freshStation();
    const [start] = dayBounds("2026-12-11", ZONE);
    live(sql, [off(start - 120), off(start - 60), off(start), on(start + 60)]);
    expect(dayGrid(sql, "2026-12-11", ZONE)).toEqual([{ from: start, to: start + 60, on: false }, { from: start + 60, to: start + 90, on: true }]);
  });

  it("lists power lost and restored, newest first", () => {
    const sql = freshStation();
    live(sql, [on(T0), off(T0 + 60), off(T0 + 120), on(T0 + 180)]);
    expect(gridEvents(sql, T0 - 1)).toEqual([
      { at: T0 + 180, kind: "restored", soc: 80, offMin: 2 },
      { at: T0 + 60, kind: "lost", soc: 70 },
    ]);
  });
});
