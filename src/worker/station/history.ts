/* Stored history: reads for the dashboard, imports from Deye's history, the monthly
   comparison with Deye's certified month list, the operator purge, and export and
   import of whole tables (backups and moving a station). */
import type { Sample } from "../../shared/power";
import { addDays, calendarDayMs, dayBounds, monthBounds } from "../../shared/siteTime";
import { dayFrames, dayTotals, monthTotals, type MonthDay } from "../deye/api";
import { DeyeAuthHold, type Deye } from "../deye/client";
import { dayGrid, replayGrid, type GridSpan } from "./grid";
import type { ImportResult } from "./jobs/types";
import type { Sql, SqlValue } from "./sql";

const DAY_COLS = "ts, use_power, grid_power, batt_power, soc, grid_v";

/* ── Reads ── */

export interface DayTotals { use: number | null; buy: number | null; charge: number | null; discharge: number | null }
export interface Day { date: string; points: Sample[]; grid: GridSpan[]; totals: DayTotals | null }

export function readDay(sql: Sql, day: string, zone: string): Day {
  const [from, to] = dayBounds(day, zone);
  return {
    date: day,
    points: sql.all<Sample>(`SELECT ${DAY_COLS} FROM samples WHERE ts >= ? AND ts < ? ORDER BY ts`, from, to),
    grid: dayGrid(sql, day, zone),
    totals: readTotals(sql, day),
  };
}

export const readTotals = (sql: Sql, day: string) => sql.one<DayTotals>("SELECT use, buy, charge, discharge FROM daily WHERE day = ?", day);

/** Samples of `day` from `after` on (inclusive: the newest one may have been updated). */
export function readDayPoints(sql: Sql, day: string, zone: string, after: number): Sample[] {
  const [from, to] = dayBounds(day, zone);
  return sql.all<Sample>(`SELECT ${DAY_COLS} FROM samples WHERE ts >= ? AND ts < ? ORDER BY ts`, Math.max(from, after), to);
}

export interface MonthRow { day: string; use: number | null; buy: number | null; charge: number | null; discharge: number | null; outage_min: number | null; known_min: number | null }
export interface YearRow { month: string; use: number | null; buy: number | null; charge: number | null; discharge: number | null; days: number; outage_min: number | null; known_min: number | null }

export function readMonth(sql: Sql, date: string): MonthRow[] {
  return sql.all<MonthRow>("SELECT day, use, buy, charge, discharge, outage_min, known_min FROM daily WHERE day >= ? AND day < ? ORDER BY day",
    ...monthBounds(date));
}

/** `days` is coverage: how many day rows the month has (a mid-month install, a hole). */
export function readYear(sql: Sql, date: string): YearRow[] {
  const y = date.slice(0, 4);
  return sql.all<YearRow>(`SELECT substr(day, 1, 7) AS month, SUM(use) AS use, SUM(buy) AS buy, SUM(charge) AS charge, SUM(discharge) AS discharge,
      COUNT(*) AS days, SUM(outage_min) AS outage_min, SUM(known_min) AS known_min
    FROM daily WHERE day >= ? AND day < ? GROUP BY month ORDER BY month`, `${y}-01-01`, `${Number(y) + 1}-01-01`);
}

/* ── Imports from Deye ── */

export const IMPORT_MAX_DAYS = 31;

function upsertTotals(sql: Sql, day: string, t: { gen: number | null; use: number | null; buy: number | null; sell: number | null; charge: number | null; discharge: number | null }) {
  sql.run(`INSERT INTO daily (day, gen, use, buy, sell, charge, discharge) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(day) DO UPDATE SET gen = COALESCE(excluded.gen, gen), use = COALESCE(excluded.use, use), buy = COALESCE(excluded.buy, buy),
      sell = COALESCE(excluded.sell, sell), charge = COALESCE(excluded.charge, charge), discharge = COALESCE(excluded.discharge, discharge)`,
  day, t.gen, t.use, t.buy, t.sell, t.charge, t.discharge);
}

export interface ImportReport extends ImportResult { failed: number; stopped?: string; detail: { day: string; samples: number; totals: boolean; error?: string }[] }

/** Refills days [from..to] (at most 31) from Deye's history: intraday frames become samples
 *  where none are stored, day totals fill `daily`. Stops at an auth hold or when two days in a
 *  row fail the same way (Deye is down). Then rebuilds grid state from the earliest new sample. */
export async function importDays(sql: Sql, deye: Deye, from: string, to: string, zone: string, now: number): Promise<ImportReport> {
  const report: ImportReport = { days: [], totalsDays: [], samplesWritten: 0, failed: 0, detail: [] };
  let earliest: number | null = null, lastError: string | null = null;
  for (let day = from, n = 0; day <= to && n < IMPORT_MAX_DAYS; day = addDays(day, 1), n++) {
    try {
      const [frames, totals] = await Promise.all([dayFrames(deye, day), dayTotals(deye, day).catch((e: unknown) => {
        if (e instanceof DeyeAuthHold) throw e;
        return { totals: null };
      })]);
      const [start, end] = dayBounds(day, zone);
      let written = 0;
      sql.tx(() => {
        for (const f of frames) {
          const ts = Math.floor(f.ts / 60) * 60;
          if (ts < start || ts >= end) continue;
          const added = sql.run(`INSERT INTO samples (ts, gen_power, use_power, grid_power, batt_power, soc) VALUES (?, ?, ?, ?, ?, ?)
            ON CONFLICT(ts) DO NOTHING`, ts, f.gen, f.use, f.grid, f.batt, f.soc);
          if (added) { written++; earliest = Math.min(earliest ?? ts, ts); }
        }
        if (totals.totals) upsertTotals(sql, day, totals.totals);
      });
      report.samplesWritten += written;
      if (written || totals.totals) report.days.push(day);
      if (totals.totals) report.totalsDays.push(day);
      report.detail.push({ day, samples: written, totals: !!totals.totals });
      lastError = null;
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      report.failed++;
      report.detail.push({ day, samples: 0, totals: false, error: msg });
      if (error instanceof DeyeAuthHold || msg === lastError) { report.stopped = `stopped at ${day}: ${msg}`; break; }
      lastError = msg;
    }
  }
  if (earliest != null) replayGrid(sql, earliest, now, zone);
  return report;
}

/* ── Month comparison ── */

const FIELDS = ["gen", "use", "buy", "sell", "charge", "discharge"] as const;
const TOLERANCE = 0.05; // Deye reports 0.1 kWh steps
const nonZero = (r: MonthDay) => FIELDS.some((f) => Number(r[f]) > 0);

/** Deye's days before `today` with real figures that are missing here or differ by more than 0.05 kWh. */
export function monthDiff(deye: MonthDay[], stored: MonthDay[], today: string): MonthDay[] {
  const have = new Map(stored.map((r) => [r.day, r]));
  return deye.filter((x) => {
    if (x.day >= today || !nonZero(x)) return false;
    const r = have.get(x.day);
    return !r || FIELDS.some((f) => Math.abs((Number(r[f]) || 0) - (Number(x[f]) || 0)) > TOLERANCE);
  });
}

/** Days of the station's active span in the month (from the first known day, before today) that Deye
 *  has no real figures for: a stored figure without Deye's word may be a stale live reading. */
export function monthGaps(deye: MonthDay[], stored: MonthDay[], today: string, ym: string): string[] {
  const real = new Set(deye.filter(nonZero).map((x) => x.day));
  const known = [...deye, ...stored].map((x) => x.day).filter((d) => d.startsWith(ym + "-") && d < today).sort();
  if (!known.length) return [];
  const gaps: string[] = [];
  for (let d = known[0], end = monthBounds(ym)[1]; d < end && d < today; d = addDays(d, 1)) if (!real.has(d)) gaps.push(d);
  return gaps;
}

/** Compares a month with Deye's list and, with `write`, stores the differing days' totals. */
export async function refreshMonth(sql: Sql, deye: Deye, ym: string, write: boolean, today: string) {
  const deyeDays = await monthTotals(deye, ym);
  const stored = sql.all<MonthDay>("SELECT day, gen, use, buy, sell, charge, discharge FROM daily WHERE day >= ? AND day < ?", ...monthBounds(ym));
  const rows = monthDiff(deyeDays, stored, today);
  const before = new Map(stored.map((r) => [r.day, r]));
  if (write) sql.tx(() => {
    for (const r of rows) sql.run(`INSERT INTO daily (day, gen, use, buy, sell, charge, discharge) VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(day) DO UPDATE SET gen = excluded.gen, use = excluded.use, buy = excluded.buy, sell = excluded.sell,
        charge = excluded.charge, discharge = excluded.discharge`, r.day, r.gen, r.use, r.buy, r.sell, r.charge, r.discharge);
  });
  return { ym, deyeDays: deyeDays.length, changes: rows.map((r) => ({ day: r.day, before: before.get(r.day) ?? null, after: r })),
    gaps: monthGaps(deyeDays, stored, today, ym) };
}

/* ── Purge ── */

/** Samples and inverter history in [from, to] (readings stored while the logger replayed a frozen
 *  value). A dry run only counts. Day totals are never touched. */
export function purge(sql: Sql, from: number, to: number, confirm: boolean, zone: string, now: number) {
  const count = (table: string) => sql.one<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table} WHERE ts >= ? AND ts <= ?`, from, to)!.n;
  const counts = { samples: count("samples"), device_samples: count("device_samples") };
  if (!confirm) return { dryRun: true, from, to, ...counts, days: [] as string[] };
  const days = sql.tx(() => {
    sql.run("DELETE FROM samples WHERE ts >= ? AND ts <= ?", from, to);
    sql.run("DELETE FROM device_samples WHERE ts >= ? AND ts <= ?", from, to);
    return replayGrid(sql, from, now, zone);
  });
  return { dryRun: false, from, to, ...counts, days };
}

/* ── Export / import ── */

export const TABLES = ["samples", "daily", "device_samples", "settings", "channels"] as const;
export type Table = typeof TABLES[number];
const PAGE = 2000;

/** Every row of `table`, read a page at a time. */
export function* exportRows(sql: Sql, table: Table): Generator<Record<string, any>> {
  if (table === "settings") { yield sql.one("SELECT cap_kwh, low_soc, rate FROM settings")!; return; }
  if (table === "channels") {
    for (const r of sql.all<{ sn: string; channels: string }>("SELECT sn, channels FROM device WHERE channels != '{}' ORDER BY sn")) {
      yield { sn: r.sn, channels: JSON.parse(r.channels) };
    }
    return;
  }
  if (table === "device_samples") {
    let after = { ts: -1, sn: "" };
    for (;;) {
      const rows = sql.all<{ sn: string; ts: number; data: string }>(
        "SELECT sn, ts, data FROM device_samples WHERE ts > ? OR (ts = ? AND sn > ?) ORDER BY ts, sn LIMIT ?", after.ts, after.ts, after.sn, PAGE);
      yield* rows;
      if (rows.length < PAGE) return;
      after = rows[rows.length - 1];
    }
  }
  const spec = {
    samples: { cols: "ts, gen_power, use_power, grid_power, batt_power, soc, grid_v", key: "ts", start: -1 as SqlValue },
    daily: { cols: "day, gen, use, buy, sell, charge, discharge, outage_min, known_min", key: "day", start: "" as SqlValue },
  }[table];
  if (!spec) throw new Error(`unknown table ${table}`);
  let after = spec.start;
  for (;;) {
    const rows = sql.all<Record<string, any>>(`SELECT ${spec.cols} FROM ${table} WHERE ${spec.key} > ? ORDER BY ${spec.key} LIMIT ?`, after, PAGE);
    yield* rows;
    if (rows.length < PAGE) return;
    after = rows[rows.length - 1][spec.key];
  }
}

const num = (row: Record<string, unknown>, k: string, required = false): number | null => {
  const v = row[k];
  if (v == null && !required) return null;
  if (typeof v !== "number" || !Number.isFinite(v)) throw new Error(`row field ${k} must be a number`);
  return v;
};
const int = (row: Record<string, unknown>, k: string) => {
  const v = num(row, k, true)!;
  if (!Number.isInteger(v)) throw new Error(`row field ${k} must be an integer`);
  return v;
};
const day = (row: Record<string, unknown>) => {
  if (typeof row.day !== "string" || calendarDayMs(row.day) == null) throw new Error("row field day must be YYYY-MM-DD");
  return row.day;
};
const text = (row: Record<string, unknown>, k: string) => {
  if (typeof row[k] !== "string" || !row[k]) throw new Error(`row field ${k} must be text`);
  return row[k] as string;
};

/** Stores exported rows: samples where none are stored (or fills fields a stored one lacks), inverter history where none is stored, day rows merged
 *  (imported values win where given), settings replaced, battery channels merged. Imported samples
 *  rebuild grid state from the earliest one. */
export function importRows(sql: Sql, table: Table, rows: Record<string, unknown>[], zone: string, now: number) {
  if (!(TABLES as readonly string[]).includes(table)) throw new Error(`unknown table ${table}`);
  let inserted = 0, earliest: number | null = null;
  sql.tx(() => {
    for (const r of rows) {
      if (table === "samples") {
        const ts = int(r, "ts");
        // A stored sample keeps its values; fields it lacks (Deye's history has no grid voltage) are filled.
        // RETURNING names the rows inserted or filled (changes() does not count upsert updates in DO storage).
        const n = sql.all(`INSERT INTO samples (ts, gen_power, use_power, grid_power, batt_power, soc, grid_v) VALUES (?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(ts) DO UPDATE SET gen_power = COALESCE(samples.gen_power, excluded.gen_power), use_power = COALESCE(samples.use_power, excluded.use_power), grid_power = COALESCE(samples.grid_power, excluded.grid_power), batt_power = COALESCE(samples.batt_power, excluded.batt_power), soc = COALESCE(samples.soc, excluded.soc), grid_v = COALESCE(samples.grid_v, excluded.grid_v)
          WHERE (samples.gen_power IS NULL AND excluded.gen_power IS NOT NULL) OR (samples.use_power IS NULL AND excluded.use_power IS NOT NULL) OR (samples.grid_power IS NULL AND excluded.grid_power IS NOT NULL) OR (samples.batt_power IS NULL AND excluded.batt_power IS NOT NULL) OR (samples.soc IS NULL AND excluded.soc IS NOT NULL) OR (samples.grid_v IS NULL AND excluded.grid_v IS NOT NULL)
          RETURNING ts`, ts, num(r, "gen_power"), num(r, "use_power"), num(r, "grid_power"), num(r, "batt_power"), num(r, "soc"), num(r, "grid_v"));
        if (n.length) { inserted++; earliest = Math.min(earliest ?? ts, ts); }
      } else if (table === "daily") {
        inserted += sql.run(`INSERT INTO daily (day, gen, use, buy, sell, charge, discharge, outage_min, known_min) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(day) DO UPDATE SET gen = COALESCE(excluded.gen, gen), use = COALESCE(excluded.use, use), buy = COALESCE(excluded.buy, buy),
            sell = COALESCE(excluded.sell, sell), charge = COALESCE(excluded.charge, charge), discharge = COALESCE(excluded.discharge, discharge),
            outage_min = COALESCE(excluded.outage_min, outage_min), known_min = COALESCE(excluded.known_min, known_min)`,
        day(r), num(r, "gen"), num(r, "use"), num(r, "buy"), num(r, "sell"), num(r, "charge"), num(r, "discharge"), num(r, "outage_min"), num(r, "known_min"));
      } else if (table === "device_samples") {
        const data = typeof r.data === "string" ? r.data : JSON.stringify(r.data ?? null);
        inserted += sql.run("INSERT INTO device_samples (sn, ts, data) VALUES (?, ?, ?) ON CONFLICT DO NOTHING", text(r, "sn"), int(r, "ts"), data);
      } else if (table === "settings") {
        inserted += sql.run("UPDATE settings SET cap_kwh = ?, low_soc = ?, rate = ?", num(r, "cap_kwh"), num(r, "low_soc") ?? 20, num(r, "rate"));
      } else {
        const sn = text(r, "sn");
        const add = r.channels && typeof r.channels === "object" ? r.channels as Record<string, number> : {};
        const row = sql.one<{ channels: string }>("SELECT channels FROM device WHERE sn = ?", sn);
        const seen: Record<string, number> = row ? JSON.parse(row.channels) : {};
        for (const [k, v] of Object.entries(add)) if (Number.isFinite(v)) seen[k] = Math.max(seen[k] ?? 0, v);
        inserted += sql.run("INSERT INTO device (sn, channels) VALUES (?, ?) ON CONFLICT(sn) DO UPDATE SET channels = excluded.channels", sn, JSON.stringify(seen));
      }
    }
    if (earliest != null) replayGrid(sql, earliest, now, zone);
  });
  return { inserted, earliest };
}
