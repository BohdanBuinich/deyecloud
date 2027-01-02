/* Battery wear from stored samples.

   Usable capacity is measured, not assumed: over a continuous discharge, the energy
   delivered divided by the charge it cost is what the pack really holds:
       capacity = Σ(P·dt) / Δcharge × 100
   Only discharges count, because charging includes conversion losses. The BMS reports
   whole percents, so a stretch is measured from its first drop to its last, and must cost
   MIN_DROP to mean anything. The percent it starts at is left out: it may be half used, and
   a full pack stays at 100 % for three percents' worth of energy. A day's estimate is the
   median of its stretches; the capacity now is the median of the last RECENT_DAYS. */
import { DEEP_DISCHARGE_SOC, type BatteryHealth } from "../../../shared/contract";
import { MINUTE_S } from "../../../shared/durations";
import { JOULES_PER_KWH, type Sample } from "../../../shared/power";
import { dayAt, dayBounds } from "../../../shared/siteTime";
import { mean, median } from "./stats";

type HealthSample = Pick<Sample, "ts" | "soc" | "batt_power">;
interface Known {
  ts: number;
  soc: number;
  batt_power: number;
}
/** The moment the charge fell to `soc`, and the energy given by then. */
interface Drop {
  ts: number;
  soc: number;
  kwh: number;
}
export interface Discharge {
  end: number;
  capKwh: number;
  drop: number;
}

const FLOWING_W = 100;
const MIN_DROP = 15;
/** The charge can slip back this much (%) on its way down. */
const SLIP = 1;
const MAX_GAP_S = 15 * MINUTE_S;
const RECENT_DAYS = 10;
const MIN_READINGS = 50;

const isKnown = (s: HealthSample): s is Known => s.soc != null && s.batt_power != null;
/** Energy the battery gave between two readings (kWh), the power changing evenly from one to the other. */
const givenBetween = (a: Known, b: Known) =>
  (((Math.max(0, a.batt_power) + Math.max(0, b.batt_power)) / 2) * (b.ts - a.ts)) / JOULES_PER_KWH;

/** Unbroken discharges deep enough to measure the capacity by. */
export function discharges(samples: readonly HealthSample[]): Discharge[] {
  const found: Discharge[] = [];
  /** `kwh` given so far; `top` and `low` are the first and the newest drop. */
  let run: { last: Known; kwh: number; top: Drop | null; low: Drop } | null = null;
  const finish = () => {
    if (!run?.top) return;
    const { top, low } = run,
      drop = top.soc - low.soc;
    if (drop >= MIN_DROP) found.push({ end: low.ts, drop, capKwh: ((low.kwh - top.kwh) / drop) * 100 });
  };
  for (const s of samples) {
    const flowing = isKnown(s) && s.batt_power > FLOWING_W;
    if (run && flowing && s.ts - run.last.ts <= MAX_GAP_S && s.soc <= run.low.soc + SLIP) {
      run.kwh += givenBetween(run.last, s);
      run.last = s;
      if (s.soc < run.low.soc) {
        run.low = { ts: s.ts, soc: s.soc, kwh: run.kwh };
        run.top ??= run.low;
      }
      continue;
    }
    finish();
    run = flowing ? { last: s, kwh: 0, top: null, low: { ts: s.ts, soc: s.soc, kwh: 0 } } : null;
  }
  finish();
  return found;
}

/** Values grouped by the station day of their time; the values come oldest first. */
function byDay<T>(items: T[], at: (item: T) => number, zone: string): T[][] {
  const days: T[][] = [];
  let end = -Infinity;
  for (const item of items) {
    if (at(item) >= end) {
      end = dayBounds(dayAt(at(item), zone), zone)[1];
      days.push([]);
    }
    days[days.length - 1].push(item);
  }
  return days;
}

/** Wear over the samples of the last `days`. Null when they show no battery at work. `ratedKwh` is null when the rating is unknown. */
export function batteryHealth(
  samples: readonly HealthSample[],
  ratedKwh: number | null,
  days: number,
  zone: string,
): BatteryHealth | null {
  const known = samples.filter(isKnown);
  if (known.length < MIN_READINGS || !known.some((s) => Math.abs(s.batt_power) > FLOWING_W)) return null;

  const estimates = byDay(discharges(samples), (d) => d.end, zone).map((day) => median(day.map((d) => d.capKwh))!);
  const capKwh = median(estimates.slice(-RECENT_DAYS));
  const full = ratedKwh ?? capKwh;
  const delivered = known.reduce(
    (sum, s, i) => (i && s.ts - known[i - 1].ts <= MAX_GAP_S ? sum + givenBetween(known[i - 1], s) : sum),
    0,
  );
  const ranges = byDay(known, (s) => s.ts, zone)
    .map((day) => day.map((s) => s.soc))
    .map((soc) => ({ min: Math.min(...soc), max: Math.max(...soc) }));
  return {
    days,
    ratedKwh,
    capKwh,
    // A new pack can hold a little more than its rating.
    soh: ratedKwh && capKwh ? Math.min(100, Math.round((capKwh / ratedKwh) * 100)) : null,
    cycles: full ? Math.round((delivered / full) * 10) / 10 : null,
    dod: {
      avg: Math.round(mean(ranges.map((r) => r.max - r.min))),
      minSoc: Math.min(...ranges.map((r) => r.min)),
      lowDays: ranges.filter((r) => r.min < DEEP_DISCHARGE_SOC).length,
    },
  };
}
