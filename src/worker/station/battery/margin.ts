/* How far off the runtime usually is, found by replaying it over the station's own past:
   at every hour, what would have been said, and how long would the battery have lasted? */
import { DAY_S, HOUR_S } from "../../../shared/durations";
import { SAMPLE_SPAN_S } from "../../../shared/power";
import { drawing, hoursFor, recentLoad, type LoadSample } from "./load";
import { quantile } from "./stats";

/** Shares of the capacity the replays use up: from a full, a half-used and a low battery. */
const CHARGES = [0.9, 0.5, 0.2];
/** The range is to hold this share of the replays. */
const COVERAGE = 0.9;
const MIN_REPLAYS = 24;
const MIN_MARGIN = 0.1;
/** Also the margin of a forecast whose accuracy is not known. */
export const MAX_MARGIN = 0.3;

type Measured = LoadSample & { use_power: number };

/** Hours the building took to use `kwh` from the first sample on. Null when the record ends
 *  or breaks before that. */
function hoursTaken(samples: readonly Measured[], first: number, kwh: number): number | null {
  let left = kwh * 1000;
  for (let i = first; i + 1 < samples.length; i++) {
    const { ts, use_power } = samples[i],
      hours = (samples[i + 1].ts - ts) / HOUR_S;
    if (hours > SAMPLE_SPAN_S / HOUR_S) return null;
    if (use_power * hours >= left) return (ts - samples[first].ts) / HOUR_S + left / use_power;
    left -= use_power * hours;
  }
  return null;
}

/** The share of the runtime that COVERAGE of the replays miss by at most. Null with too little history. */
export function runtimeMargin(samples: readonly LoadSample[], capKwh: number): number | null {
  const measured = samples.filter(drawing);
  const errors: number[] = [];
  const charges = CHARGES.map((share) => share * capKwh);
  let next = 0,
    start = 0;
  measured.forEach(({ ts }, i) => {
    if (ts < next) return;
    next = ts + HOUR_S;
    // Samples are chronological. Keep the window to the day preceding this replay.
    while (measured[start].ts <= ts - DAY_S) start++;
    const load = recentLoad(measured.slice(start, i + 1), ts);
    if (!load || load.partial) return;
    for (const kwh of charges) {
      const taken = hoursTaken(measured, i, kwh);
      if (taken) errors.push(Math.abs(taken / hoursFor(kwh, load) - 1));
    }
  });
  return errors.length < MIN_REPLAYS ? null : Math.min(MAX_MARGIN, Math.max(MIN_MARGIN, quantile(errors, COVERAGE)!));
}
