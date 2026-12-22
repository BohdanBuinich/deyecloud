/* Days refilled from Deye's history: the inverter's past readings become samples where none
   is stored, the station's totals complete the day. */
import { addDays, dayBounds, daysBetween } from "../../../shared/siteTime";
import type { Deye } from "../../deye/client";
import { DeyeHold } from "../../deye/errors";
import { dayTotals } from "../../deye/history";
import { inverterHistory, type PastReport } from "../../deye/inverter";
import { errorText } from "../../errorText";
import { MEASURE_POINTS, measures } from "../device/measures";
import { readDevice } from "../device/snapshot";
import { replayGrid } from "../grid/spans";
import { mergeEnergy } from "../storage/daily";
import { addSample, sampleMinute } from "../storage/samples";
import type { Sql } from "../storage/sql";

export const REFILL_MAX_DAYS = 31;

export interface RefillReport {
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

/** Stores the readings of [start, end) that fill an empty minute; returns those minutes. */
function addReadings(sql: Sql, readings: PastReport[], [start, end]: [number, number]): number[] {
  return readings.flatMap(({ at, points }) => {
    const ts = sampleMinute(at), m = measures(points);
    if (ts < start || ts >= end) return [];
    const added = addSample(sql, { ts, gen_power: m.genPower, use_power: m.usePower, grid_power: m.gridPower, batt_power: m.battPower, soc: m.soc, grid_v: m.gridV });
    return added ? [ts] : [];
  });
}

/** What Deye has of a day. One part is worth storing without the other; only a hold concerns both. */
async function fetchDay(deye: Deye, sn: string | null, day: string, [start, end]: [number, number], now: number) {
  const [readings, totals] = await Promise.allSettled([
    sn == null ? [] : inverterHistory(deye, sn, MEASURE_POINTS, start, Math.min(end, now)),
    dayTotals(deye, day),
  ]);
  for (const part of [readings, totals]) if (part.status === "rejected" && part.reason instanceof DeyeHold) throw part.reason;
  return {
    readings: readings.status === "fulfilled" ? readings.value : [],
    totals: totals.status === "fulfilled" ? totals.value : null,
    error: readings.status === "rejected" ? readings.reason as unknown : null,
  };
}

/** Refills [from..to], at most REFILL_MAX_DAYS. It stops when Deye is left alone, or when
 *  two days in a row fail alike (Deye is down), then rebuilds grid state from the first new sample. */
export async function refillDays(sql: Sql, deye: Deye, from: string, to: string, zone: string, now: number): Promise<RefillReport> {
  const report: RefillReport = { days: [], totalsDays: [], samplesWritten: 0, failed: 0, detail: [] };
  const sn = readDevice(sql, now)?.sn ?? null;
  let earliest = Infinity, lastError: string | null = null;
  for (const day of daysBetween(from, addDays(to, 1)).slice(0, REFILL_MAX_DAYS)) {
    const bounds = dayBounds(day, zone);
    const { readings, totals, error } = await fetchDay(deye, sn, day, bounds, now)
      .catch((reason: unknown) => ({ readings: [], totals: null, error: reason }));
    const added = sql.tx(() => {
      if (totals) mergeEnergy(sql, totals);
      return addReadings(sql, readings, bounds);
    });
    earliest = Math.min(earliest, ...added);
    report.samplesWritten += added.length;
    if (added.length || totals) report.days.push(day);
    if (totals) report.totalsDays.push(day);
    const message = error == null ? null : errorText(error);
    report.detail.push({ day, samples: added.length, totals: totals != null, ...(message != null && { error: message }) });
    if (message != null) report.failed++;
    if (error instanceof DeyeHold || (message != null && message === lastError)) {
      report.stopped = `stopped at ${day}: ${message}`;
      break;
    }
    lastError = message;
  }
  if (Number.isFinite(earliest)) replayGrid(sql, earliest, now, zone);
  return report;
}
