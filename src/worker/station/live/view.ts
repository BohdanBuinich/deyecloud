/* What pages are shown. The status is built once per collection (or settings change)
   and kept in memory and in one row: a page that connects reads that row, not the
   hundred rows the status is made of. A page gets only the part of today it lacks. */
import { BUILD } from "../../../shared/build";
import { dayPatch, type DayPatch, type Holding, type Status, type Sync } from "../../../shared/contract";
import type { Sample } from "../../../shared/power";
import { dayAt, dayBounds } from "../../../shared/siteTime";
import { readReading } from "../collect";
import type { StationEnv } from "../config";
import { readDevice } from "../device";
import { dayGrid, powerSummary } from "../grid";
import { readTotals } from "../history";
import { readBatteryConfig, readBatteryHealth } from "../jobs";
import { cutoff, readSettings } from "../settings";
import type { Sql } from "../sql";

const SAMPLE_COLS = "ts, use_power, grid_power, batt_power, soc, grid_v";

export function buildStatus(sql: Sql, env: StationEnv, now: number): Status {
  const settings = readSettings(sql);
  const health = readBatteryHealth(sql);
  const config = readBatteryConfig(sql);
  return {
    reading: readReading(sql),
    power: powerSummary(sql, now, readDevice(sql, now)?.alarms?.active ?? []),
    battery: { capKwh: settings.capKwh ?? health?.capKwh ?? health?.ratedKwh ?? null, ...cutoff(config?.shutdown, settings.cutoffSoc) },
    lowSoc: settings.lowSoc,
    station: { name: env.BUILDING_NAME || null, address: env.BUILDING_ADDRESS || null },
  };
}

/** Samples of `date` from `since` on (all of it when null), with its grid and totals. */
export function readPatch(sql: Sql, zone: string, date: string, since: number | null): DayPatch {
  const [from, to] = dayBounds(date, zone);
  const points = sql.all<Sample>(`SELECT ${SAMPLE_COLS} FROM samples WHERE ts >= ? AND ts < ? ORDER BY ts`, Math.max(from, since ?? from), to);
  return dayPatch({ date, points, grid: dayGrid(sql, date, zone), totals: readTotals(sql, date) }, since);
}

export class StationView {
  private status: Status | null = null;

  constructor(private readonly sql: Sql, private readonly env: StationEnv, private readonly zone: string) {}

  /** Rebuilds the status from storage and keeps it. */
  refresh(now: number): Status {
    this.status = buildStatus(this.sql, this.env, now);
    this.sql.run(`INSERT INTO live_status (id, status, built_at) VALUES (1, ?, ?)
      ON CONFLICT(id) DO UPDATE SET status = excluded.status, built_at = excluded.built_at`, JSON.stringify(this.status), now);
    return this.status;
  }

  current(now: number): Status {
    if (this.status) return this.status;
    const row = this.sql.one<{ status: string }>("SELECT status FROM live_status");
    this.status = row ? JSON.parse(row.status) as Status : this.refresh(now);
    return this.status;
  }

  /** A sync with today from `since` on; the whole of today when `since` is null. */
  sync(now: number, since: number | null, withDay = true): Sync {
    const today = dayAt(now, this.zone);
    const msg: Sync = { t: "sync", build: BUILD, serverTime: now, status: this.current(now) };
    if (withDay) msg.day = readPatch(this.sql, this.zone, today, since);
    return msg;
  }

  /** Where today's patch for a page starts: after what it holds of today, or from the start. */
  since(now: number, holding: Holding): number | null {
    return holding.date === dayAt(now, this.zone) ? holding.after : null;
  }
}
