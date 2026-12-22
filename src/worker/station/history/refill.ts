/* Days refilled from Deye's history: its five-minute frames become samples where none is
   stored, its totals complete the day. */
import { addDays, dayBounds, daysBetween } from "../../../shared/siteTime";
import type { Deye } from "../../deye/client";
import { dayFrames, dayTotals, type Frame } from "../../deye/history";
import { DeyeAuthHold } from "../../deye/login";
import { errorText } from "../../errorText";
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

/** Stores the frames of [start, end) that fill an empty minute; returns those minutes. */
function addFrames(sql: Sql, frames: Frame[], [start, end]: [number, number]): number[] {
  return frames.flatMap((f) => {
    const ts = sampleMinute(f.ts);
    if (ts < start || ts >= end) return [];
    const added = addSample(sql, { ts, gen_power: f.gen, use_power: f.use, grid_power: f.grid, batt_power: f.batt, soc: f.soc, grid_v: null });
    return added ? [ts] : [];
  });
}

/** Refills [from..to], at most REFILL_MAX_DAYS. It stops when Deye logins are on hold, or when
 *  two days in a row fail alike (Deye is down), then rebuilds grid state from the first new sample. */
export async function refillDays(sql: Sql, deye: Deye, from: string, to: string, zone: string, now: number): Promise<RefillReport> {
  const report: RefillReport = { days: [], totalsDays: [], samplesWritten: 0, failed: 0, detail: [] };
  let earliest = Infinity, lastError: string | null = null;
  for (const day of daysBetween(from, addDays(to, 1)).slice(0, REFILL_MAX_DAYS)) {
    try {
      const [frames, totals] = await Promise.all([dayFrames(deye, day), dayTotals(deye, day).catch((error: unknown) => {
        if (error instanceof DeyeAuthHold) throw error;
        return null; // the frames are worth storing without the totals
      })]);
      const added = sql.tx(() => {
        if (totals) mergeEnergy(sql, totals);
        return addFrames(sql, frames, dayBounds(day, zone));
      });
      earliest = Math.min(earliest, ...added);
      report.samplesWritten += added.length;
      if (added.length || totals) report.days.push(day);
      if (totals) report.totalsDays.push(day);
      report.detail.push({ day, samples: added.length, totals: totals != null });
      lastError = null;
    } catch (error) {
      const message = errorText(error);
      report.failed++;
      report.detail.push({ day, samples: 0, totals: false, error: message });
      if (error instanceof DeyeAuthHold || message === lastError) {
        report.stopped = `stopped at ${day}: ${message}`;
        break;
      }
      lastError = message;
    }
  }
  if (Number.isFinite(earliest)) replayGrid(sql, earliest, now, zone);
  return report;
}
