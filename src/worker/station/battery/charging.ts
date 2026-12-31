/* When the battery will be full, from how long each percent took before. The inverter
   charges at 16 kW up to about 84 % and slows to 6.5 kW from 90 %, so the present power says
   little about the rest. Times per percent need neither the capacity nor the losses. */
import { SAMPLE_SPAN_S, type Sample } from "../../../shared/power";
import { mean } from "./stats";

type ChargeSample = Pick<Sample, "ts" | "soc" | "batt_power">;
/** Seconds the battery spends at each whole percent while charging. */
export type ChargeTimes = Record<string, number>;

/** Charging below this (W) is topping up, not a charge. */
const CHARGING_W = 500;

const isCharging = ({ batt_power }: ChargeSample) => batt_power != null && batt_power < -CHARGING_W;

/** The mean time at each percent over the charges in the samples. A mean, because readings
 *  minutes apart show each time only as a few steps, which even out. The charge can slip
 *  back a percent on its way: a percent is reached once, by the highest charge so far. */
export function chargeTimes(samples: readonly ChargeSample[]): ChargeTimes {
  const seen: Record<string, number[]> = {};
  /** This charge's highest percent, and when it got there; null for the one it started at. */
  let top: { percent: number; at: number | null } | null = null;
  samples.forEach((b, i) => {
    const a = samples[i - 1];
    if (b.soc == null) {
      top = null;
      return;
    }
    if (!top || a?.soc == null || !isCharging(a) || b.ts - a.ts > SAMPLE_SPAN_S) {
      top = { percent: Math.floor(b.soc), at: null };
      return;
    }
    for (let percent = top.percent + 1; percent <= b.soc; percent++) {
      const at = a.ts + ((b.ts - a.ts) * (percent - a.soc)) / (b.soc - a.soc);
      if (top.at != null) (seen[percent - 1] ??= []).push(at - top.at);
      top = { percent, at };
    }
  });
  return Object.fromEntries(Object.entries(seen).map(([percent, times]) => [percent, Math.round(mean(times))]));
}

/** Seconds until full from the newest sample. Null when the battery is not charging, is full, or was never seen charging. */
export function secondsToFull(samples: readonly ChargeSample[], times: ChargeTimes): number | null {
  const last = samples.at(-1),
    learned = Object.keys(times).map(Number);
  if (last?.soc == null || last.soc >= 100 || !isCharging(last) || !learned.length) return null;
  /** A percent never seen takes as long as the nearest one that was. */
  const timeAt = (percent: number) =>
    times[learned.reduce((best, p) => (Math.abs(p - percent) < Math.abs(best - percent) ? p : best))];
  const now = Math.floor(last.soc);
  // Since this charge first got here: hours of rest at 98 % are not time spent on it.
  const charge = samples.slice(samples.findLastIndex((s) => s.soc == null || !isCharging(s)) + 1);
  const since = charge.find((s) => s.soc! >= now)!.ts;
  let seconds = Math.max(0, timeAt(now) - (last.ts - since));
  for (let percent = now + 1; percent < 100; percent++) seconds += timeAt(percent);
  return seconds;
}
