/* Building power summary: when the current grid state began, the battery's recent
   draw, whether the inverter reports a fault, and minutes without mains per day.
   Computed by the cron from `samples` and kept in meta, so the public status
   route reads two small rows instead of scanning samples on every visit. */
import { avgBattW, currentSince, outageMinutes, socAt, spans, type Sample } from "../shared/power";
import { addDays, dayAt, dayBounds, type SiteTimeZone } from "../shared/siteTime";
import { pointValue } from "./deye";

export interface BuildingPower {
  at: number;
  on: boolean | null;       // mains present at the newest sample
  since: number | null;     // when that state began
  sinceSoc: number | null;  // charge at that moment
  avgBattW: number | null;  // battery power over the last 15 min (+ discharge)
  fault: boolean;           // Deye reports an ongoing alarm of fault level
  alerts: number;           // ongoing Deye alarms of any level
}

/** Highest grid phase voltage the inverter reports, or null when it reports none. */
export function gridVoltage(dataList: { key: string; value: string }[] | undefined): number | null {
  let best: number | null = null;
  for (const d of dataList || []) {
    if (!/^GridVoltage(L[1-3])?$/.test(d.key)) continue;
    const v = pointValue(d.value);
    if (v != null && v >= 0 && v < 1000) best = best == null ? v : Math.max(best, v);
  }
  return best;
}

const SAMPLE_COLS = "ts, use_power, grid_power, batt_power, soc, grid_v";
const POWER_KEY = "building_power";

export async function readPower(db: D1Database): Promise<BuildingPower | null> {
  const row = await db.prepare("SELECT v FROM meta WHERE k=?").bind(POWER_KEY).first<{ v: string }>();
  try { return row ? JSON.parse(row.v) as BuildingPower : null; } catch { return null; }
}

/** Write outage minutes for every station-local day the samples touch. */
function outageRows(db: D1Database, samples: Sample[], days: string[], zone: SiteTimeZone, now: number): D1PreparedStatement[] {
  const sp = spans(samples, now);
  return days.map((day) => {
    const [from, to] = dayBounds(day, zone);
    const { out, known } = outageMinutes(sp, from, Math.min(to, now));
    return db.prepare("UPDATE daily SET outage_min=?, known_min=? WHERE day=?").bind(out, known, day);
  });
}

/** Recompute the summary after a stored sample. Reads the last three days of samples
 *  (≈ 860 rows); the first run also backfills outage minutes for every stored day. */
export async function refreshPower(db: D1Database, zone: SiteTimeZone, now: number, dev: { alarms?: { active: { level: number }[] } } | null): Promise<BuildingPower> {
  const today = dayAt(now, zone);
  const from = dayBounds(addDays(today, -2), zone)[0];
  const { results } = await db.prepare(`SELECT ${SAMPLE_COLS} FROM samples WHERE ts >= ? ORDER BY ts`).bind(from).all<Sample>();
  const samples = results as Sample[];
  const prev = await readPower(db);
  const cur = currentSince(spans(samples, now));
  // No change of state inside the window: the stretch began before it, keep the older start.
  let since = cur?.since ?? null;
  if (cur && prev?.on === cur.on && prev.since != null && since != null && since <= from + 60 && prev.since < since) since = prev.since;
  const active = dev?.alarms?.active ?? [];
  const power: BuildingPower = {
    at: now,
    on: cur?.on ?? null,
    since,
    sinceSoc: since != null ? (since === prev?.since ? prev.sinceSoc : socAt(samples, since)) : null,
    avgBattW: avgBattW(samples, now),
    fault: active.some((a) => Number(a.level) >= 2),
    alerts: active.length,
  };
  const stmts = outageRows(db, samples, [addDays(today, -2), addDays(today, -1), today], zone, now);
  stmts.push(db.prepare("INSERT INTO meta (k,v) VALUES (?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").bind(POWER_KEY, JSON.stringify(power)));
  if (!(await db.prepare("SELECT 1 FROM meta WHERE k='outage_backfill'").first())) {
    const all = (await db.prepare(`SELECT ${SAMPLE_COLS} FROM samples ORDER BY ts`).all<Sample>()).results as Sample[];
    const days = [...new Set(all.map((s) => dayAt(s.ts, zone)))];
    stmts.push(...outageRows(db, all, days, zone, now));
    stmts.push(db.prepare("INSERT INTO meta (k,v) VALUES ('outage_backfill','1') ON CONFLICT(k) DO NOTHING"));
  }
  await db.batch(stmts);
  return power;
}
