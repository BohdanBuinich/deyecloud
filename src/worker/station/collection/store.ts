/* Storing one collection in one transaction. A reading with a stale timestamp only marks the
   station frozen. */
import type { Reading } from "../../../shared/contract";
import { freshness } from "../../../shared/freshness";
import { storeSnapshot } from "../device/snapshot";
import { storeTrends } from "../device/trends";
import { mergeEnergy } from "../storage/daily";
import { mergeSample, newestSampleAt, sampleMinute } from "../storage/samples";
import type { Sql } from "../storage/sql";
import type { Fetched } from "./fetch";
import { observation, type Observation } from "./observation";

export interface Applied {
  observedAt: number | null;
  /** The minute this reading was stored at, or null when it was too old to store. */
  sampleTs: number | null;
  /** The newest sample stored before this collection. */
  previousTs: number | null;
}

/** Keeps the newest reading; an older one never replaces it. */
function storeReading(sql: Sql, o: Observation, at: number): void {
  sql.run(`INSERT INTO reading (id, observed_at, soc, batt_power, use_power, grid_power, grid_v) VALUES (1, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET observed_at = excluded.observed_at, soc = excluded.soc, batt_power = excluded.batt_power,
      use_power = excluded.use_power, grid_power = excluded.grid_power, grid_v = excluded.grid_v
    WHERE excluded.observed_at >= reading.observed_at`,
  at, o.soc, o.battPower, o.usePower, o.gridPower, o.gridV);
}

/** Stores a collection. Throws why Deye was not read when neither source gave a usable reading. */
export function applyReading(sql: Sql, f: Fetched, now: number): Applied {
  const o = observation(f.station, f.device, now);
  const { observedAt } = o;
  if (f.error && observedAt == null) throw f.error;
  return sql.tx(() => {
    sql.run("UPDATE health SET last_poll_ok = ?, last_error = NULL, last_error_at = NULL", now);
    if (f.device) storeSnapshot(sql, f.device);
    if (storeTrends(sql, f.trendReports, now)) sql.run("UPDATE health SET last_trend_at = ?", now);
    if (f.energy) mergeEnergy(sql, f.energy);
    const previousTs = newestSampleAt(sql);
    if (observedAt != null) storeReading(sql, o, observedAt);
    if (observedAt == null || freshness(observedAt, now) !== "current") {
      sql.run("UPDATE health SET frozen_since = COALESCE(frozen_since, ?)", observedAt ?? now);
      return { observedAt, sampleTs: null, previousTs };
    }
    sql.run("UPDATE health SET frozen_since = NULL");
    const ts = sampleMinute(observedAt);
    mergeSample(sql, { ts, gen_power: o.genPower, use_power: o.usePower, grid_power: o.gridPower, batt_power: o.battPower, soc: o.soc, grid_v: o.gridV });
    return { observedAt, sampleTs: ts, previousTs };
  });
}

export const readReading = (sql: Sql): Reading | null => sql.one<Reading>(`SELECT observed_at AS observedAt, soc, batt_power AS battPower,
  use_power AS usePower, grid_power AS gridPower, grid_v AS gridV FROM reading`);
