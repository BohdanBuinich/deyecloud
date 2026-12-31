/* Charge readings no battery can have, such as a missing one stored as 0. */
import { MINUTE_S } from "../../../shared/durations";
import type { Sample } from "../../../shared/power";

/** No pack moves faster than this (percent a minute): 16 kW moves this one by 0.4. */
const MAX_RATE = 3;

/** The samples with the charge unknown where it jumped. A real 0 % is reached step by step. */
export function withoutGlitches<S extends Pick<Sample, "ts" | "soc">>(samples: readonly S[]): S[] {
  let last: { ts: number; soc: number } | null = null;
  return samples.map((sample) => {
    const { ts, soc } = sample;
    if (soc == null) return sample;
    if (last && Math.abs(soc - last.soc) > (MAX_RATE * (ts - last.ts)) / MINUTE_S) return { ...sample, soc: null };
    last = { ts, soc };
    return sample;
  });
}
