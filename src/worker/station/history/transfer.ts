/* Whole tables out of the station and back in: backups, and moving a station. Every table
   names the rows it takes, how they are read and what a restored row does to a stored one. */
import * as v from "valibot";
import { DayDate, Settings } from "../../../shared/contract";
import { MeasurePoint } from "../../deye/inverter";
import { saveSettings } from "../settings";
import { learnChannels } from "../device/channels";
import { replayGrid } from "../grid/spans";
import { DAILY_COLUMNS, mergeDay, type DailyRow } from "../storage/daily";
import { fillSample, SAMPLE_ROW_COLUMNS, type SampleRow } from "../storage/samples";
import type { Sql } from "../storage/sql";
import type { Table } from "../../../shared/contract/backup";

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
  /** Only sample rows change the grid timeline. */
  sampleTime?: (row: R) => number;
}

function transfer<R>({ row, read, write, sampleTime }: Transfer<R>) {
  const batch = v.array(row);
  return {
    read,
    importBatch(sql: Sql, rows: unknown[], zone: string, now: number) {
      const parsed = v.parse(batch, rows);
      return sql.tx(() => {
        let inserted = 0;
        let earliest = Infinity;
        for (const record of parsed) {
          if (!write(sql, record)) continue;
          inserted++;
          if (sampleTime) earliest = Math.min(earliest, sampleTime(record));
        }
        if (earliest !== Infinity) replayGrid(sql, earliest, now, zone);
        return inserted;
      });
    },
  };
}

const measure = v.nullish(v.number(), null);
const time = v.pipe(v.number(), v.integer());
const serial = v.pipe(v.string(), v.nonEmpty());

// SQLite json_each expects an array of measurement objects. Preserve the original
// serialized data so exports continue to round-trip byte for byte.
const measurements = v.pipe(v.string(), v.parseJson(), v.array(MeasurePoint));
const deviceData = v.pipe(
  v.string(),
  v.check((data) => v.safeParse(measurements, data).success, "invalid measurement list"),
);

const TRANSFERS = {
  samples: transfer<SampleRow>({
    row: v.object({
      ts: time,
      gen_power: measure,
      use_power: measure,
      grid_power: measure,
      batt_power: measure,
      soc: measure,
      grid_v: measure,
    }),
    read: (sql) =>
      paged((after) =>
        sql.all(`SELECT ${SAMPLE_ROW_COLUMNS} FROM samples WHERE ts > ? ORDER BY ts LIMIT ?`, after?.ts ?? -1, PAGE),
      ),
    write: fillSample,
    sampleTime: (sample) => sample.ts,
  }),
  daily: transfer<DailyRow>({
    row: v.object({
      day: DayDate,
      gen: measure,
      use: measure,
      buy: measure,
      sell: measure,
      charge: measure,
      discharge: measure,
      outage_min: measure,
      known_min: measure,
    }),
    read: (sql) =>
      paged((after) =>
        sql.all(`SELECT ${DAILY_COLUMNS} FROM daily WHERE day > ? ORDER BY day LIMIT ?`, after?.day ?? "", PAGE),
      ),
    write: mergeDay,
  }),
  device_samples: transfer<{ sn: string; ts: number; data: string }>({
    row: v.object({ sn: serial, ts: time, data: deviceData }),
    read: (sql) =>
      paged((after) =>
        sql.all(
          "SELECT sn, ts, data FROM device_samples WHERE (ts, sn) > (?, ?) ORDER BY ts, sn LIMIT ?",
          after?.ts ?? -1,
          after?.sn ?? "",
          PAGE,
        ),
      ),
    write: (sql, r) =>
      sql.run("INSERT INTO device_samples (sn, ts, data) VALUES (?, ?, ?) ON CONFLICT DO NOTHING", r.sn, r.ts, r.data) >
      0,
  }),
  settings: transfer<{ cap_kwh: number | null; low_soc: number; cutoff_soc: number | null; rate: number | null }>({
    row: v.object({
      cap_kwh: v.optional(Settings.entries.capKwh, null),
      low_soc: Settings.entries.lowSoc,
      cutoff_soc: v.optional(Settings.entries.cutoffSoc, null),
      rate: v.optional(Settings.entries.rate, null),
    }),
    read: (sql) => sql.all("SELECT cap_kwh, low_soc, cutoff_soc, rate FROM settings"),
    write: (sql, r) =>
      saveSettings(sql, { capKwh: r.cap_kwh, lowSoc: r.low_soc, cutoffSoc: r.cutoff_soc, rate: r.rate }),
  }),
  channels: transfer<{ sn: string; channels: Record<string, number> }>({
    row: v.object({ sn: serial, channels: v.record(v.string(), v.number()) }),
    read: (sql) =>
      sql
        .all<{ sn: string; channels: string }>("SELECT sn, channels FROM device WHERE channels != '{}' ORDER BY sn")
        .map(({ sn, channels }) => ({ sn, channels: JSON.parse(channels) as Record<string, number> })),
    write: (sql, r) => learnChannels(sql, r.sn, r.channels),
  }),
} satisfies Record<Table, unknown>;

export const exportRows = (sql: Sql, table: Table): Iterable<unknown> => TRANSFERS[table].read(sql);

export const importRows = (sql: Sql, table: Table, rows: unknown[], zone: string, now: number): number =>
  TRANSFERS[table].importBatch(sql, rows, zone, now);
