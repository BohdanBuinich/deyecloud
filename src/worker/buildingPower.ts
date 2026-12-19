/* Building power summary: when the current grid state began, the battery's recent
   draw, whether the inverter reports a fault, and minutes without mains per day.
   The collector keeps it in meta, so the public status route reads one small row. */
import { avgBattW, currentSince, socAt, spans, type Sample } from "../shared/power";
import { addDays, dayAt, dayBounds, type SiteTimeZone } from "../shared/siteTime";
import { outageStatement, type DayWindow } from "./collector/outage";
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

export const POWER_KEY = "building_power";
export const SAMPLE_COLS = "ts, use_power, grid_power, batt_power, soc, grid_v";
/** A stretch broken by a longer unknown gap starts again (see `currentSince`). */
const STRETCH_GAP_S = 30 * 60;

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

export async function readPower(db: D1Database): Promise<BuildingPower | null> {
  const row = await db.prepare("SELECT v FROM meta WHERE k=?").bind(POWER_KEY).first<{ v: string }>();
  try { return row ? JSON.parse(row.v) as BuildingPower : null; } catch { return null; }
}

/** The summary from recent samples. When the current state already held at the start
 *  of `samples`, it began no later than the previous summary said. */
export function summarizePower(samples: Sample[], prev: BuildingPower | null, now: number,
  alarms: { level: number }[] = []): BuildingPower {
  const sp = spans(samples, now);
  const cur = currentSince(sp);
  let since = cur?.since ?? null;
  const firstKnown = sp.find((s) => s.on != null);
  const heldAtStart = cur != null && firstKnown != null && since === firstKnown.from
    && samples.length > 0 && since - samples[0].ts <= STRETCH_GAP_S;
  if (heldAtStart && prev?.on === cur.on && prev.since != null && prev.since < since!) since = prev.since;
  return {
    at: now,
    on: cur?.on ?? null,
    since,
    sinceSoc: since != null ? (since === prev?.since ? prev.sinceSoc : socAt(samples, since)) : null,
    avgBattW: avgBattW(samples, now),
    fault: alarms.some((a) => Number(a.level) >= 2),
    alerts: alarms.length,
  };
}

export function powerStatement(db: D1Database, power: BuildingPower): D1PreparedStatement {
  return db.prepare("INSERT INTO meta (k,v) VALUES (?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").bind(POWER_KEY, JSON.stringify(power));
}

export const dayWindows = (days: string[], zone: SiteTimeZone): DayWindow[] =>
  [...new Set(days)].sort().map((day) => { const [from, to] = dayBounds(day, zone); return { day, from, to }; });

/** Days whose outage minutes a new sample at `ts` can change: its own day and, when the
 *  previous sample was on an earlier day, the days since then (at most three in all). */
export function touchedDays(previous: number | null, ts: number, zone: SiteTimeZone): string[] {
  const last = dayAt(ts, zone);
  const earliest = addDays(last, -2);
  const first = previous != null && previous < ts ? dayAt(previous, zone) : last;
  const days: string[] = [];
  for (let d = first < earliest ? earliest : first; d <= last; d = addDays(d, 1)) days.push(d);
  return days;
}

/** Recompute outage minutes for stored days, e.g. after a history import. */
export async function refreshOutages(db: D1Database, days: string[], zone: SiteTimeZone, now: number): Promise<void> {
  if (days.length) await outageStatement(db, dayWindows(days, zone), now).run();
}
