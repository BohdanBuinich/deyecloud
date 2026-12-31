/* The current reading, its sample, grid spans and gap job commit together. */
import type { Reading } from "../../../shared/contract";
import { freshness, STALE_AFTER_S } from "../../../shared/freshness";
import { storeSnapshot } from "../device/snapshot";
import { storeTrends } from "../device/trends";
import { replayGrid } from "../grid/spans";
import { noteGap } from "../jobs/gap";
import { mergeEnergy } from "../storage/daily";
import { mergeSample, newestSampleAt, sampleRow } from "../storage/samples";
import type { Sql } from "../storage/sql";
import type { Fetched } from "./fetch";
import { observation, type Observation } from "./observation";

export interface Applied {
  observedAt: number | null;
  /** The minute this reading was stored at, or null when it was too old to store. */
  sampleTs: number | null;
  /** The newest sample stored before this collection. */
  previousTs: number | null;
  /** Earliest minute to resend, or null for the first sync of the day. */
  patchFrom: number | null;
}

/** Keeps the newest reading; an older one never replaces it. */
function storeReading(sql: Sql, o: Observation, at: number): void {
  sql.run(
    `INSERT INTO reading (id, observed_at, soc, batt_power, use_power, grid_power, grid_v) VALUES (1, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET observed_at = excluded.observed_at, soc = excluded.soc, batt_power = excluded.batt_power,
      use_power = excluded.use_power, grid_power = excluded.grid_power, grid_v = excluded.grid_v
    WHERE excluded.observed_at >= reading.observed_at`,
    at,
    o.soc,
    o.battPower,
    o.usePower,
    o.gridPower,
    o.gridV,
  );
}

/** Stores a collection. Throws why Deye was not read when neither source gave a usable reading. */
export function applyReading(sql: Sql, f: Fetched, now: number, zone: string): Applied {
  const o = observation(f.station, f.device, now);
  const { observedAt } = o;
  if (f.error && observedAt == null) throw f.error;
  return sql.tx(() => {
    sql.run("UPDATE health SET last_poll_ok = ?, last_error = NULL, last_error_at = NULL", now);
    if (f.device) storeSnapshot(sql, f.device);
    if (storeTrends(sql, f.trendReports, now)) sql.run("UPDATE health SET last_trend_at = ?", now);
    if (f.energy) {
      mergeEnergy(sql, f.energy);
      sql.run("UPDATE health SET energy_at = ?", now);
    }
    const previousTs = newestSampleAt(sql);
    if (observedAt != null) storeReading(sql, o, observedAt);
    if (observedAt == null || freshness(observedAt, now) !== "current") {
      sql.run("UPDATE health SET frozen_since = COALESCE(frozen_since, ?)", observedAt ?? now);
      return { observedAt, sampleTs: null, previousTs, patchFrom: null };
    }
    sql.run("UPDATE health SET frozen_since = NULL");
    const row = sampleRow(observedAt, o);
    mergeSample(sql, row);
    // Deye can deliver a correction earlier than the latest stored minute.
    const patchFrom = previousTs == null ? null : Math.min(row.ts, previousTs);
    replayGrid(sql, patchFrom ?? row.ts, now, zone);
    if (previousTs != null && row.ts - previousTs > STALE_AFTER_S) noteGap(sql, previousTs, row.ts, now);
    return { observedAt, sampleTs: row.ts, previousTs, patchFrom };
  });
}

export const readReading = (sql: Sql): Reading | null =>
  sql.one<Reading>(`SELECT observed_at AS observedAt, soc, batt_power AS battPower,
  use_power AS usePower, grid_power AS gridPower, grid_v AS gridV FROM reading`);
