import type { Hono } from "hono";
import { addDays, calendarDayMs, dayAt } from "../shared/siteTime";
import { refreshOutages } from "./buildingPower";
import { dayItem, dayRange, getHistory } from "./deye";
import { SAMPLES_RETENTION_DAYS, stationDay, stationZone, type ApiEnv } from "./env";
import { refreshSummary } from "./collector";
import { backfillRange, deyeFailed, historyRevisionStatement, refreshMonthTotals } from "./historySync";

export function mountMaintenance(app: Hono<ApiEnv>) {
  // Operator: compare a month's stored day totals with Deye and fix the differing days.
  //   POST /api/_refresh_month?month=YYYY-MM[&confirm=1]   (dry run without confirm)
  app.post("/api/_refresh_month", async (c) => {
    const ym = c.req.query("month") || "";
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(ym)) return c.json({ ok: false, error: "month must be YYYY-MM" }, 400);
    if (ym > stationDay(c.env).slice(0, 7)) return c.json({ ok: false, error: "month is in the future" }, 400);
    const write = c.req.query("confirm") === "1";
    try {
      return c.json({ ok: true, dryRun: !write, ...(await refreshMonthTotals(c.env, ym, write)) });
    } catch (e: any) {
      return c.json({ ok: false, error: String(e?.message || e) }, 502);
    }
  });

  app.post("/api/_backfill", async (c) => {
    const env = c.env;
    const ymd = /^\d{4}-\d{2}-\d{2}$/;
    const from = c.req.query("from") || "";
    const today = stationDay(env);
    const to = c.req.query("to") || today;
    if (!ymd.test(from) || !ymd.test(to)) return c.json({ ok: false, error: "from/to must be YYYY-MM-DD" }, 400);

    const startMs = calendarDayMs(from), endMs = calendarDayMs(to);
    if (startMs == null || endMs == null) return c.json({ ok: false, error: "from/to must be a real YYYY-MM-DD date" }, 400);
    if (startMs > endMs) return c.json({ ok: false, error: "from must be <= to" }, 400);
    // Bound the window on both sides: samples are pruned at the retention horizon
    // (older writes would just be deleted again), and a future date returns empty.
    if (to > today) return c.json({ ok: false, error: "to is in the future" }, 400);
    if (from < addDays(today, -SAMPLES_RETENTION_DAYS))
      return c.json({ ok: false, error: `from is older than the ${SAMPLES_RETENTION_DAYS}-day samples retention` }, 400);

    const r = await backfillRange(env, from, to);
    const days = r.detail.filter(({ framesSeen, totals }) => framesSeen > 0 || totals).map(({ day }) => day);
    await refreshOutages(env.DB, days, stationZone(env), Date.now() / 1000);
    return c.json(r, r.failed ? 207 : 200);
  });
  // Operator: prove the alert channels work (sends a test message, returns statuses).
  // Operator: remove samples/device_samples in a time window — for readings that
  // were stored while the logger was offline (Deye re-serving one frozen value).
  // Dry-run by default; ?confirm=1 deletes. Window capped at 31 days. `daily` is
  // never touched (Deye's day totals are authoritative; missing days stay missing).
  app.post("/api/_purge", async (c) => {
    const env = c.env;
    const from = Number(c.req.query("from")), to = Number(c.req.query("to"));
    if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) return c.json({ ok: false, error: "from/to must be unix seconds, from < to" }, 400);
    if (to - from > 31 * 86400) return c.json({ ok: false, error: "window > 31 days" }, 400);
    const confirm = c.req.query("confirm") === "1";
    const cnt = async (t: string) => Number(((await env.DB.prepare(`SELECT COUNT(*) c FROM ${t} WHERE ts >= ? AND ts <= ?`).bind(from, to).first()) as any)?.c || 0);
    const before = { samples: await cnt("samples"), device_samples: await cnt("device_samples") };
    if (!confirm) return c.json({ ok: true, dryRun: true, from, to, wouldDelete: before });
    await env.DB.batch([
      env.DB.prepare("DELETE FROM samples WHERE ts >= ? AND ts <= ?").bind(from, to),
      env.DB.prepare("DELETE FROM device_samples WHERE ts >= ? AND ts <= ?").bind(from, to),
      env.DB.prepare("DELETE FROM meta WHERE k LIKE 'hist_v3_day_%' OR k LIKE 'batt_health_%'"),
      historyRevisionStatement(env.DB),
    ]);
    const zone = stationZone(env), days: string[] = [];
    for (let d = dayAt(from, zone), last = dayAt(to, zone); d <= last; d = addDays(d, 1)) days.push(d);
    await refreshSummary(env, Date.now() / 1000, { days, keepSince: false });
    return c.json({ ok: true, dryRun: false, from, to, deleted: before });
  });

  // Drop a `daily` row that Deye itself has no record for — left behind by the old
  // backfill, which took the next day's totals when the asked-for day was empty.
  //   POST /api/_purge_day?day=YYYY-MM-DD[&confirm=1]   (dry run without confirm)
  // Refuses unless the day is at least PURGE_MIN_AGE_DAYS old and Deye answers successfully
  // with the exact neighbouring day but no item for this one; a day Deye vouches for is never
  // removed, and a recent one is left for the retry since Deye can publish late.
  const PURGE_MIN_AGE_DAYS = 14;
  app.post("/api/_purge_day", async (c) => {
    const env = c.env;
    const day = c.req.query("day") || "";
    const ms = calendarDayMs(day);
    if (ms == null) return c.json({ ok: false, error: "day must be YYYY-MM-DD" }, 400);
    const today = stationDay(env);
    if (day >= today) return c.json({ ok: false, error: "only past days" }, 400);
    // Deye can publish a day's totals late (2026-10-31 still had none the next morning), so a
    // recent day is never judged absent: it waits for the gap retry / a later backfill.
    if (day > addDays(today, -PURGE_MIN_AGE_DAYS)) return c.json({ ok: false, error: `only days at least ${PURGE_MIN_AGE_DAYS} days old (deye may still publish it)` }, 400);
    const res = await getHistory(env, 2, ...dayRange(day));
    const err = deyeFailed(res);
    if (err) return c.json({ ok: false, error: `deye: ${err}` }, 502);
    // Absence has to be PROVEN: an explicit success with a real items array whose
    // every entry carries a full date. Anything else (no flag, a non-array, an
    // undated item) is an answer we can't read, never a "no record".
    const items = res && res.success === true && Array.isArray(res.stationDataItems) ? res.stationDataItems : null;
    const p2 = (n: number) => String(n).padStart(2, "0");
    const dated = (x: any) => x && [x.year, x.month, x.day].every((v) => Number.isInteger(v) && v > 0)
      && calendarDayMs(`${String(x.year).padStart(4, "0")}-${p2(x.month)}-${p2(x.day)}`) != null;
    if (!items || !items.every(dated)) return c.json({ ok: false, error: "deye answer not understood; nothing deleted" }, 502);
    const item = dayItem(res, day);
    if (item) return c.json({ ok: false, error: "deye has totals for this day; use /api/_backfill instead", deye: item }, 409);
    // An empty list is not proof either: Deye answered success + [] for 2026-10-31 while that
    // day's totals were simply not published yet. Absence counts only when Deye returns the
    // exact neighbouring day of the asked range and leaves this one out.
    const [a, b] = dayRange(day);
    const neighbour = a === day ? b : a;
    if (!dayItem(res, neighbour)) return c.json({ ok: false, error: `deye did not return the neighbouring day ${neighbour}; nothing deleted` }, 409);
    const row = await env.DB.prepare("SELECT * FROM daily WHERE day=?").bind(day).first();
    if (!row) return c.json({ ok: true, day, deleted: null, note: "no row" });
    if (c.req.query("confirm") !== "1") return c.json({ ok: true, dryRun: true, day, wouldDelete: row });
    await env.DB.batch([
      env.DB.prepare("DELETE FROM daily WHERE day=?").bind(day),
      env.DB.prepare("DELETE FROM meta WHERE k LIKE 'hist_v3_%' AND k LIKE ?").bind(`%${day.slice(0, 7)}%`),
      env.DB.prepare("DELETE FROM meta WHERE k LIKE 'hist_v3_year_%' AND k LIKE ?").bind(`%${day.slice(0, 4)}%`),
      env.DB.prepare("DELETE FROM meta WHERE k IN ('totals_cache','building_totals_cache')"),
    ]);
    return c.json({ ok: true, dryRun: false, day, deleted: row });
  });

}
