/* The battery forecast sent with every status: how long the charge lasts down to the
   cutoff, or when the battery is full. */
import { NO_FORECAST, type Forecast } from "../../../shared/contract";
import { HOUR_S, MINUTE_S } from "../../../shared/durations";
import type { Sample } from "../../../shared/power";
import { secondsToFull, type ChargeTimes } from "./charging";
import { recentLoad, runtime } from "./load";
import { MAX_MARGIN } from "./margin";

/** Times are given to five minutes. */
const STEP_S = 5 * MINUTE_S;

export interface ForecastInput {
  observedAt: number;
  soc: number;
  gridOn: boolean;
  /** The day up to the reading. */
  samples: readonly Sample[];
  capKwh: number | null;
  cutoffSoc: number;
  /** What the battery job learned. */
  margin: number | null;
  chargeTimes: ChargeTimes;
}

export function batteryForecast({
  observedAt,
  soc,
  gridOn,
  samples,
  capKwh,
  cutoffSoc,
  margin,
  chargeTimes,
}: ForecastInput): Forecast {
  const after = (seconds: number) => Math.round((observedAt + seconds) / STEP_S) * STEP_S;
  const load = recentLoad(samples, observedAt);
  const kwh = (Math.max(0, soc - cutoffSoc) / 100) * (capKwh ?? 0);
  // The margin was learned from whole days: it does not hold for a load known by a part of one.
  const lasts = load && kwh ? runtime(kwh, load, (load.partial ? null : margin) ?? MAX_MARGIN) : null;
  if (!gridOn)
    return {
      ...NO_FORECAST,
      empty: lasts && { cutoffSoc, from: after(lasts.from * HOUR_S), to: after(lasts.to * HOUR_S) },
    };
  const charging = secondsToFull(samples, chargeTimes);
  return { ...NO_FORECAST, full: charging == null ? null : after(charging), reserveHours: lasts && lasts.expected };
}
