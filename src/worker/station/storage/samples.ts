/* Station readings, one row per minute that has one. */
import { MINUTE_S } from "../../../shared/durations";
import { SAMPLE_SPAN_S, socAt, type Sample } from "../../../shared/power";
import type { Measured } from "../device/measures";
import type { Sql } from "./sql";
import { upsert } from "./upsert";

export const SAMPLES_RETENTION_DAYS = 90;

export const MEASURES = ["gen_power", "use_power", "grid_power", "batt_power", "soc", "grid_v"] as const;
export type SampleRow = { ts: number } & Record<(typeof MEASURES)[number], number | null>;

/** The columns of a `Sample`. */
export const SAMPLE_COLUMNS = "ts, use_power, grid_power, batt_power, soc, grid_v";
export const SAMPLE_ROW_COLUMNS = ["ts", ...MEASURES].join(", ");

export const sampleMinute = (at: number) => Math.floor(at / MINUTE_S) * MINUTE_S;

/** Map live and historical readings to the same minute and storage columns. */
export function sampleRow(at: number, m: Measured): SampleRow {
  return {
    ts: sampleMinute(at),
    gen_power: m.genPower,
    use_power: m.usePower,
    grid_power: m.gridPower,
    batt_power: m.battPower,
    soc: m.soc,
    grid_v: m.gridV,
  };
}

/** Another reading of the same minute: its known values win. */
export const mergeSample = upsert("samples", "ts", MEASURES, "merge");
/** A restored sample: stored values win, missing ones are filled. */
export const fillSample = upsert("samples", "ts", MEASURES, "fill");
/** A sample from Deye's history: only where none is stored. */
export const addSample = upsert("samples", "ts", MEASURES, "skip");

export const newestSampleAt = (sql: Sql): number | null =>
  sql.one<{ ts: number | null }>("SELECT MAX(ts) AS ts FROM samples")!.ts;

/** Samples in [from, to), oldest first. */
export const readSamples = (sql: Sql, from: number, to: number): Sample[] =>
  sql.all<Sample>(`SELECT ${SAMPLE_COLUMNS} FROM samples WHERE ts >= ? AND ts < ? ORDER BY ts`, from, to);

/** Charge at time `t`, from the samples around it. */
export const socNear = (sql: Sql, t: number): number | null =>
  socAt(
    sql.all<Sample>(
      `SELECT ${SAMPLE_COLUMNS} FROM samples WHERE ts BETWEEN ? AND ? AND soc IS NOT NULL ORDER BY ts`,
      t - 2 * SAMPLE_SPAN_S,
      t + 2 * SAMPLE_SPAN_S,
    ),
    t,
  );
