/* What the building will draw, and how long a charge lasts under it.

   The load is mostly steady: pumps and heating. One consumer of 1.3 kW stops for hours at
   a time and comes back, so the last hour alone says little about the night. The estimate
   is the last day's average; the last hour bends its beginning and fades. The hour is a
   median, which the lifts' spikes of a few minutes do not move.

   Off mains the battery gives just what the building draws: over a week the two differed by
   less than 1 %, so the inverter's own use needs no allowance. Readings come evenly, every
   READING_EVERY_S, so they are averaged without weights. */
import { DAY_S, HOUR_S } from "../../../shared/durations";
import { READING_EVERY_S } from "../../../shared/freshness";
import type { Sample } from "../../../shared/power";
import { median } from "./stats";

export type LoadSample = Pick<Sample, "ts" | "use_power">;
/** Watts: the last day's average and the last hour's median. `partial` = less than half the day was measured. */
export interface Load {
  day: number;
  hour: number;
  partial: boolean;
}
interface Runtime {
  expected: number;
  from: number;
  to: number;
}

/** How fast the last hour stops mattering (e-folding time). */
const FADE_H = 2;
const READINGS_AN_HOUR = HOUR_S / READING_EVERY_S;
/** The building never draws less than this (W): below it the inverter's output is off, or not measured. */
const MIN_W = 50;

/** The readings that say what the building draws. An empty battery's hours at 0 W are not a low load. */
export function drawing(sample: LoadSample): sample is LoadSample & { use_power: number } {
  return sample.use_power != null && sample.use_power >= MIN_W;
}

/** The load as known at `at`. Null with under an hour of readings in the day before.
 *  An hour known by a few readings counts as the day: they may all be of one lift. */
export function recentLoad(samples: readonly LoadSample[], at: number): Load | null {
  let count = 0,
    sum = 0;
  const lastHour: number[] = [];
  for (const sample of samples) {
    if (sample.ts <= at - DAY_S || sample.ts > at || !drawing(sample)) continue;
    const { ts, use_power } = sample;
    sum += use_power;
    count++;
    if (ts > at - HOUR_S) lastHour.push(use_power);
  }
  if (count < READINGS_AN_HOUR) return null;
  const day = sum / count;
  const hour = lastHour.length < READINGS_AN_HOUR / 2 ? day : median(lastHour)!;
  return { day, hour, partial: count < 12 * READINGS_AN_HOUR };
}

/** Hours until the load has used `kwh`. */
export function hoursFor(kwh: number, { day, hour }: Pick<Load, "day" | "hour">): number {
  const extra = (hour - day) * FADE_H;
  const used = (hours: number) => day * hours + extra * (1 - Math.exp(-hours / FADE_H));
  let low = 0,
    high = (kwh * 1000 + Math.max(0, -extra)) / day;
  for (let i = 0; i < 40; i++) {
    const middle = (low + high) / 2;
    if (used(middle) < kwh * 1000) low = middle;
    else high = middle;
  }
  return high;
}

/** The runtime with its range. A load above the day's average may be another water motor
 *  that stays on: the early end assumes it does. */
export function runtime(kwh: number, load: Pick<Load, "day" | "hour">, margin: number): Runtime {
  const expected = hoursFor(kwh, load);
  const from = expected * (1 - margin);
  return {
    expected,
    from: load.hour > load.day ? Math.min(from, (kwh * 1000) / load.hour) : from,
    to: expected * (1 + margin),
  };
}
