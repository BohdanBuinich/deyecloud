/* Whole tables out of the station and back in: backups, and moving a station. Every table
   names the rows it takes, how they are read and what a restored row does to a stored one. */
import * as v from "valibot";
import { DayDate } from "../../../shared/contract";
import { learnChannels } from "../device/channels";
import { replayGrid } from "../grid/spans";
import { DAILY_COLUMNS, mergeDay, type DailyRow } from "../storage/daily";
import { fillSample, SAMPLE_ROW_COLUMNS, type SampleRow } from "../storage/samples";
import type { Sql } from "../storage/sql";
import type { Table } from "./tables";

const PAGE = 2000;

/** Rows a page at a time, each page asked for after the last row of the one before. */
function* paged<R>(page: (after: R | undefined) => R[]): Generator<R> {
  let rows: R[] = [];
  do {
    rows = page(rows.at(-1));
    yield* rows;
  } while (rows.length === PAGE);
}

interface Transfer<R> {
  row: v.GenericSchema<unknown, R>;
  read: (sql: Sql) => Iterable<R>;
  /** Stores a row; false when it changed nothing. */
  write: (sql: Sql, row: R) => boolean;
}
const transfer = <R>(table: Transfer<R>) => table;

const measure = v.nullish(v.number(), null);
const time = v.pipe(v.number(), v.integer());
const serial = v.pipe(v.string(), v.nonEmpty());

const TRANSFERS = {
  samples: transfer<SampleRow>({
    row: v.object({ ts: time, gen_power: measure, use_power: measure, grid_power: measure, batt_power: measure, soc: measure, grid_v: measure }),
    read: (sql) => paged((after) => sql.all(`SELECT ${SAMPLE_ROW_COLUMNS} FROM samples WHERE ts > ? ORDER BY ts LIMIT ?`, after?.ts ?? -1, PAGE)),
    write: fillSample,
  }),
  daily: transfer<DailyRow>({
    row: v.object({ day: DayDate, gen: measure, use: measure, buy: measure, sell: measure, charge: measure, discharge: measure,
      outage_min: measure, known_min: measure }),
    read: (sql) => paged((after) => sql.all(`SELECT ${DAILY_COLUMNS} FROM daily WHERE day > ? ORDER BY day LIMIT ?`, after?.day ?? "", PAGE)),
    write: mergeDay,
  }),
  device_samples: transfer<{ sn: string; ts: number; data: string }>({
    row: v.object({ sn: serial, ts: time, data: v.string() }),
    read: (sql) => paged((after) => sql.all("SELECT sn, ts, data FROM device_samples WHERE (ts, sn) > (?, ?) ORDER BY ts, sn LIMIT ?",
      after?.ts ?? -1, after?.sn ?? "", PAGE)),
    write: (sql, r) => sql.run("INSERT INTO device_samples (sn, ts, data) VALUES (?, ?, ?) ON CONFLICT DO NOTHING", r.sn, r.ts, r.data) > 0,
  }),
  settings: transfer<{ cap_kwh: number | null; low_soc: number; cutoff_soc: number | null; rate: number | null }>({
    row: v.object({ cap_kwh: measure, low_soc: v.number(), cutoff_soc: measure, rate: measure }),
    read: (sql) => sql.all("SELECT cap_kwh, low_soc, cutoff_soc, rate FROM settings"),
    write: (sql, r) => sql.run("UPDATE settings SET cap_kwh = ?, low_soc = ?, cutoff_soc = ?, rate = ?", r.cap_kwh, r.low_soc, r.cutoff_soc, r.rate) > 0,
  }),
  channels: transfer<{ sn: string; channels: Record<string, number> }>({
    row: v.object({ sn: serial, channels: v.record(v.string(), v.number()) }),
    read: (sql) => sql.all<{ sn: string; channels: string }>("SELECT sn, channels FROM device WHERE channels != '{}' ORDER BY sn")
      .map(({ sn, channels }) => ({ sn, channels: JSON.parse(channels) as Record<string, number> })),
    write: (sql, r) => learnChannels(sql, r.sn, r.channels),
  }),
} satisfies Record<Table, unknown>;

/** The rows' own types meet only inside one entry, so a table picked by name is read as this. */
const transferOf = (table: Table) => TRANSFERS[table] as Transfer<unknown>;

export const exportRows = (sql: Sql, table: Table): Iterable<unknown> => transferOf(table).read(sql);

/** Stores exported rows, all or none; a malformed row throws a ValiError. Samples rebuild grid
 *  state from the earliest one that was new. Returns how many rows changed something. */
export function importRows(sql: Sql, table: Table, rows: unknown[], zone: string, now: number): number {
  const { row, write } = transferOf(table);
  return sql.tx(() => {
    const written = v.parse(v.array(row), rows).filter((r) => write(sql, r));
    if (table === "samples" && written.length) {
      replayGrid(sql, (written as SampleRow[]).reduce((first, { ts }) => Math.min(first, ts), Infinity), now, zone);
    }
    return written.length;
  });
}
