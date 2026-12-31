/* Days refilled from Deye's history: the inverter's past readings become samples where none
   is stored, the station's totals complete the day. */
import { addDays, dayBounds } from "../../../shared/siteTime";
import type { Deye } from "../../deye/client";
import { DeyeHold } from "../../deye/errors";
import { dayTotals, type DayEnergy } from "../../deye/history";
import { inverterHistory } from "../../deye/inverter";
import { errorText } from "../../errorText";
import { MEASURE_POINTS, measures } from "../device/measures";
import { readDevice } from "../device/snapshot";
import { replayGrid } from "../grid/spans";
import { mergeEnergy } from "../storage/daily";
import { addSample, sampleRow, type SampleRow } from "../storage/samples";
import type { Sql } from "../storage/sql";

export const REFILL_MAX_DAYS = 31;

interface RefillReport {
  /** Days that received samples or totals. */
  days: string[];
  /** Days Deye had totals for. */
  totalsDays: string[];
  samplesWritten: number;
  failed: number;
  /** Why the refill ended before the last day. */
  stopped?: string;
  detail: { day: string; samples: number; totals: boolean; error?: string }[];
}

/** Earlier samples can change the current grid state and the rolling 24-hour forecast. */
export function affectsLive(report: RefillReport, today: string): boolean {
  return report.samplesWritten > 0 || report.totalsDays.includes(today);
}

interface RefillDay {
  day: string;
  samples: SampleRow[];
  totals: DayEnergy | null;
  error?: string;
  held: boolean;
}

/** A failed source should never discard the other source's answer. */
async function fetchDay(deye: Deye, sn: string | null, day: string, zone: string, now: number): Promise<RefillDay> {
  const [start, end] = dayBounds(day, zone);
  const [readings, totals] = await Promise.allSettled([
    sn == null ? [] : inverterHistory(deye, sn, MEASURE_POINTS, start, Math.min(end, now)),
    dayTotals(deye, day),
  ]);
  const errors: unknown[] = [];
  if (readings.status === "rejected") errors.push(readings.reason);
  if (totals.status === "rejected") errors.push(totals.reason);
  const samples: SampleRow[] = [];
  if (readings.status === "fulfilled") {
    for (const { at, points } of readings.value) {
      if (at < start || at >= end || at > now) continue;
      samples.push(sampleRow(at, measures(points)));
    }
  }
  return {
    day,
    samples,
    totals: totals.status === "fulfilled" ? totals.value : null,
    error: errors.length ? [...new Set(errors.map((reason) => errorText(reason)))].join("; ") : undefined,
    held: errors.some((reason) => reason instanceof DeyeHold),
  };
}

/** Commit the usable results and their derived grid history as one synchronous write. */
function storeDays(sql: Sql, days: RefillDay[], zone: string, now: number): RefillReport {
  return sql.tx(() => {
    const report: RefillReport = { days: [], totalsDays: [], samplesWritten: 0, failed: 0, detail: [] };
    let earliest = Infinity;
    for (const { day, samples, totals, error } of days) {
      if (totals) {
        mergeEnergy(sql, totals);
        report.totalsDays.push(day);
      }
      let added = 0;
      for (const sample of samples) {
        if (!addSample(sql, sample)) continue;
        earliest = Math.min(earliest, sample.ts);
        added++;
      }
      if (added || totals) report.days.push(day);
      report.samplesWritten += added;
      if (error != null) report.failed++;
      report.detail.push({ day, samples: added, totals: totals != null, ...(error != null && { error }) });
    }
    if (Number.isFinite(earliest)) replayGrid(sql, earliest, now, zone);
    return report;
  });
}

/** Fetch at most a month, stopping on a hold or two identical consecutive failures.
 * Only normalized rows are buffered. No transaction spans a network request. */
export async function refillDays(
  sql: Sql,
  deye: Deye,
  from: string,
  to: string,
  zone: string,
  now: number,
): Promise<RefillReport> {
  const sn = readDevice(sql, now)?.sn ?? null;
  const days: RefillDay[] = [];
  let stopped: string | undefined;
  for (let day = from; day <= to && days.length < REFILL_MAX_DAYS; day = addDays(day, 1)) {
    const result = await fetchDay(deye, sn, day, zone, now);
    const previous = days.at(-1);
    days.push(result);
    if (result.held || (result.error != null && result.error === previous?.error)) {
      stopped = `stopped at ${day}: ${result.error}`;
      break;
    }
  }
  const report = storeDays(sql, days, zone, now);
  if (stopped) report.stopped = stopped;
  return report;
}
