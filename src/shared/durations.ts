/* Lengths of time. Times are unix seconds everywhere but in timers, which take milliseconds.
   Imports nothing: the scripts load it in Node. */
export const MINUTE_S = 60;
export const HOUR_S = 60 * MINUTE_S;
export const DAY_S = 24 * HOUR_S;

export const MINUTE_MS = 60_000;

export const HOUR_MIN = 60;
export const DAY_MIN = 24 * HOUR_MIN;

export const unixNow = (): number => Math.floor(Date.now() / 1000);
