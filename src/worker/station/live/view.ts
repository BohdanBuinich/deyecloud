/* What pages are shown. The status is built once per collection (or settings change)
   and kept in memory and in one row: a page that connects reads that row, not the
   hundreds of rows the status is made of. A row of another build may have another shape
   and is not used. A page gets only the part of today it lacks. */
import { BUILD } from "../../../shared/build";
import type { Holding, Status, Sync } from "../../../shared/contract";
import { dayAt } from "../../../shared/siteTime";
import type { StationEnv } from "../config";
import { readPatch } from "../history/read";
import type { Sql } from "../storage/sql";
import { buildStatus } from "./status";

export class StationView {
  private status: Status | null = null;

  constructor(
    private readonly sql: Sql,
    private readonly env: StationEnv,
    private readonly zone: string,
  ) {}

  /** Rebuilds the status from storage and keeps it. */
  refresh(now: number): Status {
    this.status = buildStatus(this.sql, this.env, now);
    this.sql.run(
      `INSERT INTO live_status (id, build, status) VALUES (1, ?, ?)
      ON CONFLICT(id) DO UPDATE SET build = excluded.build, status = excluded.status`,
      BUILD,
      JSON.stringify(this.status),
    );
    return this.status;
  }

  current(now: number): Status {
    if (this.status) return this.status;
    const row = this.sql.one<{ status: string }>("SELECT status FROM live_status WHERE build = ?", BUILD);
    this.status = row ? (JSON.parse(row.status) as Status) : this.refresh(now);
    return this.status;
  }

  /** A sync with today from `since` on; the whole of today when `since` is null. */
  sync(now: number, since: number | null, withDay = true): Sync {
    const msg: Sync = { t: "sync", build: BUILD, serverTime: now, status: this.current(now) };
    if (withDay) msg.day = readPatch(this.sql, dayAt(now, this.zone), this.zone, since);
    return msg;
  }

  /** Only a previous sample from today can serve as the start of an update. */
  sinceSample(now: number, previous: number | null): number | null {
    return previous == null ? null : this.since(now, { date: dayAt(previous, this.zone), after: previous });
  }

  /** Where today's patch for a page starts: after what it holds of today, or from the start. */
  since(now: number, holding: Holding): number | null {
    return holding.date === dayAt(now, this.zone) ? holding.after : null;
  }
}
