import { dayEnergy, dayRange, getHistory, getStationId, pointValue, toSec } from "./deye";
import { isAuthEnvelope, isAuthHold } from "./deyeHttp";
import { stationDay, stationZone, type Env } from "./env";
import { monthDiff, monthGaps, parseMonth, type DayTotals } from "./monthCheck";
import { addDays, calendarDayMs, dayBounds, monthBounds } from "../shared/siteTime";

const D1_BUDGET = 50, D1_FIXED = 29, D1_PER_DAY = 2;
const IMPORT_COVERAGE_D1 = 2;
const FETCH_BUDGET = 50, FETCH_FIXED = 2, FETCH_PER_DAY = 2;
const BACKFILL_MAX_DAYS = Math.max(1, Math.min(
  Math.floor((D1_BUDGET - D1_FIXED - IMPORT_COVERAGE_D1) / D1_PER_DAY),
  Math.floor((FETCH_BUDGET - FETCH_FIXED) / FETCH_PER_DAY),
));
// Keep part of the collection budget available for the live snapshot and rollups.
const CRON_TICK_D1 = 16, CRON_TICK_FETCH = 6;
export const SELF_HEAL_MAX_DAYS = Math.max(1, Math.min(
  Math.floor((D1_BUDGET - D1_FIXED - CRON_TICK_D1) / D1_PER_DAY),
  Math.floor((FETCH_BUDGET - FETCH_FIXED - CRON_TICK_FETCH) / FETCH_PER_DAY),
));

export const HISTORY_REV_KEY = "history_rev";
/** Imported samples can land anywhere in a day: clients that keep a day in memory
 *  reload it once this revision changes. */
export const historyRevisionStatement = (db: D1Database) =>
  db.prepare(`INSERT INTO meta (k,v) VALUES ('${HISTORY_REV_KEY}','1')
    ON CONFLICT(k) DO UPDATE SET v=CAST(CAST(meta.v AS INTEGER) + 1 AS TEXT)`);
export const bumpHistoryRevision = (db: D1Database) => historyRevisionStatement(db).run();

// Deye answers with HTTP 200 even when the call failed, so both shapes have to be
// checked explicitly or a failure reads back as an empty-but-successful day.
export function deyeFailed(res: any): string | null {
  if (!res) return "no response";
  if (res.success === false) return `${res.code || ""} ${res.msg || ""}`.trim() || "success:false";
  if (typeof res.status === "number" && res.status >= 400) return `http ${res.status}`;
  return null;
}

// Refill [from..to] (YYYY-MM-DD, inclusive, both validated by the caller) from
// Deye's history: frames → samples, day totals → daily. Never clobbers cron rows.
// Processes at most `maxDays` days from `from` and reports the resume point.
export async function backfillRange(env: Env, from: string, to: string, maxDays = BACKFILL_MAX_DAYS) {
  const startMs = calendarDayMs(from)!, endMs = calendarDayMs(to)!;
  const requested = Math.round((endMs - startMs) / 86400000) + 1;
  const days = Math.min(requested, maxDays);
  const lastMs = startMs + (days - 1) * 86400000;

  const report: any[] = [];
  let samplesWritten = 0, daysWritten = 0, failed = 0;
  let firstFailedMs: number | null = null;
  let lastErr: string | null = null, stoppedAt: number | null = null;
  const sid = getStationId(env);
  const zone = stationZone(env);

  for (let ms = startMs; ms <= lastMs; ms += 86400000) {
    const day = new Date(ms).toISOString().slice(0, 10);
    try {
      const [fres, tres] = await Promise.all([
        getHistory(env, 1, day, day, sid),
        getHistory(env, 2, ...dayRange(day), sid).catch((e: any) => ({ __rejected: e })), // keep the rejection, don't flatten it
      ]);
      // A Deye error envelope still returns HTTP 200 with no stationDataItems —
      // without this it would look like "0 frames, success" and hide the failure.
      const fErr = deyeFailed(fres);
      if (fErr) { const e: any = new Error(`frames: ${fErr}`); e.auth = isAuthEnvelope(fres); throw e; }
      // The day-totals call is allowed to fail on its own (frames are still worth
      // keeping) but it must be REPORTED — silently dropping it is how a partial
      // backfill gets mistaken for a complete one — and an auth failure there is
      // just as fatal for the remaining days as one on the frames call.
      if (tres && tres.__rejected && isAuthHold(tres.__rejected)) throw tres.__rejected;
      if (isAuthEnvelope(tres)) { const e: any = new Error(`totals: ${deyeFailed(tres)}`); e.auth = true; throw e; }
      const tErr = tres && tres.__rejected ? `request failed: ${String(tres.__rejected.message || tres.__rejected)}` : deyeFailed(tres);

      // Match the cron's observation minute; raw seconds would miss the PK.
      const seen = new Set<number>();
      const rows: any[] = [];
      const [start, end] = dayBounds(day, zone);
      let peak = 0, peakTs: number | null = null;
      for (const x of fres.stationDataItems || []) {
        const rawTs = toSec(x.timeStamp);
        if (rawTs == null || rawTs < start || rawTs >= end) continue;
        const ts = Math.floor(rawTs / 60) * 60;
        if (seen.has(ts)) continue;
        seen.add(ts);
        const g = pointValue(x.generationPower) ?? null;
        if (g != null && g > peak) { peak = g; peakTs = ts; }
        rows.push({ t: ts, g, u: pointValue(x.consumptionPower) ?? null, w: pointValue(x.wirePower ?? x.gridPower) ?? null,
          b: pointValue(x.batteryPower) ?? null, s: pointValue(x.batterySOC) ?? null });
      }

      const stmts: any[] = [];
      let sampleStmtAt = -1; // which batch result carries the sample insert, if any
      if (rows.length) {
        sampleStmtAt = stmts.length;
        // One statement for the whole day. `WHERE true` is required so SQLite
        // attaches ON CONFLICT to the INSERT rather than the SELECT.
        stmts.push(
          env.DB.prepare(
            `INSERT INTO samples (ts, gen_power, use_power, grid_power, batt_power, soc)
             SELECT json_extract(value,'$.t'), json_extract(value,'$.g'), json_extract(value,'$.u'),
                    json_extract(value,'$.w'), json_extract(value,'$.b'), json_extract(value,'$.s')
             FROM json_each(?) WHERE true
             ON CONFLICT(ts) DO NOTHING`
          ).bind(JSON.stringify(rows))
        );
      }
      const t = !tErr ? dayEnergy(tres, day) : null;
      if (t) {
        stmts.push(
          env.DB.prepare(
            `INSERT INTO daily (day, gen, use, buy, sell, charge, discharge, peak_power, peak_ts)
             VALUES (?,?,?,?,?,?,?,?,?)
             ON CONFLICT(day) DO UPDATE SET gen=COALESCE(excluded.gen,daily.gen), use=COALESCE(excluded.use,daily.use), buy=COALESCE(excluded.buy,daily.buy),
               sell=COALESCE(excluded.sell,daily.sell), charge=COALESCE(excluded.charge,daily.charge), discharge=COALESCE(excluded.discharge,daily.discharge),
               peak_power=CASE WHEN excluded.peak_power > COALESCE(daily.peak_power,-1) THEN excluded.peak_power ELSE daily.peak_power END,
               peak_ts=CASE WHEN excluded.peak_power > COALESCE(daily.peak_power,-1) THEN excluded.peak_ts ELSE daily.peak_ts END`
          ).bind(day, t.gen, t.use, t.buy, t.sell, t.charge, t.discharge,
                 peakTs != null ? peak : null, peakTs)
        );
      }

      let wrote = 0;
      if (stmts.length) {
        const res = await env.DB.batch(stmts);
        // Report rows actually inserted, not rows fetched — with DO NOTHING most
        // of a partially-covered day is already present and writes nothing. Read
        // the sample statement's own result: when a day has totals but no frames
        // res[0] is the daily upsert, and counting it would invent a sample.
        if (sampleStmtAt >= 0) {
          const r: any = res[sampleStmtAt];
          wrote = (r && r.meta && r.meta.changes) || 0;
        }
      }
      if (wrote) await bumpHistoryRevision(env.DB);
      samplesWritten += wrote;
      if (t) daysWritten++;
      if (tErr) { failed++; if (firstFailedMs == null) firstFailedMs = ms; }
      report.push({ day, framesSeen: rows.length, samplesInserted: wrote, totals: !!t, ...(tErr ? { totalsError: tErr } : {}) });
      lastErr = null; // a good day breaks any "consecutive identical failure" streak
    } catch (e: any) {
      failed++;
      if (firstFailedMs == null) firstFailedMs = ms;
      const msg = String((e && e.message) || e);
      report.push({ day, error: msg });
      // Stop walking when the failure is not per-day: an auth hold / auth
      // envelope will fail every remaining day identically (and each try still
      // pays the login guard's D1 reads), and two consecutive identical errors
      // mean Deye itself is down. The response's retryFrom covers the rest.
      const sameAsLast = lastErr === msg;
      lastErr = msg;
      if (isAuthHold(e) || e.auth || sameAsLast) { stoppedAt = ms; break; }
    }
  }

  const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
  const processed = stoppedAt != null ? Math.round((stoppedAt - startMs) / 86400000) + 1 : days;
  return {
    ok: failed === 0,
    from, to, daysRequested: requested, daysProcessed: processed,
    samplesWritten, daysWritten, failed,
    maxDaysPerCall: maxDays,
    ...(stoppedAt != null ? { stopped: `stopped early at ${iso(stoppedAt)}: ${lastErr}` } : {}),
    // Resume point for the rest of the range; null when the range is finished.
    nextFrom: requested > processed ? iso(startMs + processed * 86400000) : null,
    // Days that errored are NOT covered by nextFrom (which only moves forward) —
    // re-run from here to retry them, otherwise a failed day is silently skipped.
    retryFrom: firstFailedMs != null ? iso(firstFailedMs) : null,
    detail: report,
  };
}

// Re-read one month's day totals from Deye (one call) and, with write, store every day whose
// D1 row is missing or differs (see monthCheck.ts). Peak power is kept. Throws when Deye fails.
export async function refreshMonthTotals(env: Env, ym: string, write: boolean) {
  const [start, end] = monthBounds(ym);
  const res = await getHistory(env, 2, start, addDays(end, -1));
  const err = deyeFailed(res);
  if (err) throw new Error(`deye: ${err}`);
  const deye = parseMonth(res, ym);
  const { results } = await env.DB.prepare("SELECT day,gen,use,buy,sell,charge,discharge FROM daily WHERE day >= ? AND day < ?")
    .bind(start, end).all();
  const d1 = results as unknown as DayTotals[];
  const today = stationDay(env);
  const rows = monthDiff(deye, d1, today);
  const gaps = monthGaps(deye, d1, today, ym);
  const before = new Map(d1.map((r) => [r.day, r]));
  const changes = rows.map((r) => ({ day: r.day, before: before.get(r.day) || null, after: r }));
  if (write && rows.length) {
    const st = env.DB.prepare(
      `INSERT INTO daily (day,gen,use,buy,sell,charge,discharge) VALUES (?,?,?,?,?,?,?)
       ON CONFLICT(day) DO UPDATE SET gen=excluded.gen, use=excluded.use, buy=excluded.buy, sell=excluded.sell,
         charge=excluded.charge, discharge=excluded.discharge`);
    await env.DB.batch(rows.map((r) => st.bind(r.day, r.gen, r.use, r.buy, r.sell, r.charge, r.discharge)));
  }
  return { ym, deyeDays: deye.length, changes, gaps };
}
