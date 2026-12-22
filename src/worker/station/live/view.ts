/* What pages are shown. The status is built once per collection (or settings change)
   and kept in memory and in one row: a page that connects reads that row, not the
   hundred rows the status is made of. A page gets only the part of today it lacks. */
import { BUILD } from "../../../shared/build";
import type { Holding, Status, Sync } from "../../../shared/contract";
import { dayAt } from "../../../shared/siteTime";
import { readReading } from "../collection/reading";
import type { StationEnv } from "../config";
import { readBatteryConfig } from "../device/batteryConfig";
import { readDevice } from "../device/snapshot";
import { powerSummary } from "../grid/power";
import { readPatch } from "../history/read";
import { readBatteryHealth } from "../jobs/battery";
import { cutoff, readSettings } from "../settings";
import type { Sql } from "../storage/sql";

function buildStatus(sql: Sql, env: StationEnv, now: number): Status {
  const settings = readSettings(sql);
  const health = readBatteryHealth(sql);
  const config = readBatteryConfig(sql);
  return {
    reading: readReading(sql),
    power: powerSummary(sql, now, readDevice(sql, now)?.alarms?.active ?? []),
    battery: { capKwh: settings.capKwh ?? health?.capKwh ?? health?.ratedKwh ?? null, ...cutoff(config?.shutdown ?? null, settings.cutoffSoc) },
    lowSoc: settings.lowSoc,
    station: { name: env.BUILDING_NAME || null, address: env.BUILDING_ADDRESS || null },
  };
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
    const msg: Sync = { t: "sync", build: BUILD, serverTime: now, status: this.current(now) };
    if (withDay) msg.day = readPatch(this.sql, dayAt(now, this.zone), this.zone, since);
    return msg;
  }

  /** Where today's patch for a page starts: after what it holds of today, or from the start. */
  since(now: number, holding: Holding): number | null {
    return holding.date === dayAt(now, this.zone) ? holding.after : null;
  }
}
