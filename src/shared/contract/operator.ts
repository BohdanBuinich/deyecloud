/* What the signed-in operator's screens exchange with the station. */
import * as v from "valibot";

/* ── Sign-in ── */

export type LoginError = "invalid_pin" | "rate_limited" | "operator_not_configured";
export type LoginResult = { ok: true } | { ok: false; error: LoginError; retryAfter?: number };

/* ── Settings ── */

/** The range each setting accepts; the form and the station check the same one. */
const SETTING_RANGES = {
  capKwh: { min: 1, max: 200 },
  lowSoc: { min: 5, max: 60 },
  cutoffSoc: { min: 0, max: 50 },
  rate: { min: 0, max: 100 },
} as const;

const within = ({ min, max }: { min: number; max: number }) => v.pipe(v.number(), v.minValue(min), v.maxValue(max));
const wholeWithin = (range: { min: number; max: number }) => v.pipe(within(range), v.integer());

export const Settings = v.object({
  /** Battery capacity; null uses the measured one. */
  capKwh: v.nullable(within(SETTING_RANGES.capKwh)),
  /** The charge below which the battery counts as low. */
  lowSoc: wholeWithin(SETTING_RANGES.lowSoc),
  /** The charge the inverter shuts down at, when Deye does not say. */
  cutoffSoc: v.nullable(wholeWithin(SETTING_RANGES.cutoffSoc)),
  /** Grid tariff per kWh. */
  rate: v.nullable(within(SETTING_RANGES.rate)),
});
export type Settings = v.InferOutput<typeof Settings>;

/* ── Readings ── */

/** The window battery wear is measured over. */
export const WEAR_DAYS = 60;

/** A day whose charge falls below this (%) discharged the battery deeply. */
export const DEEP_DISCHARGE_SOC = 20;

/** Battery wear measured from stored samples. */
export interface BatteryHealth {
  /** The window analysed. */
  days: number;
  /** The BMS's rated capacity at the pack's nominal voltage. */
  ratedKwh: number | null;
  /** Usable capacity measured lately. */
  capKwh: number | null;
  /** Measured over rated capacity, %. */
  soh: number | null;
  /** Equivalent full cycles in the window. */
  cycles: number | null;
  /** Daily charge swing, the lowest charge, and the days below DEEP_DISCHARGE_SOC. */
  dod: { avg: number | null; minSoc: number | null; lowDays: number };
}

/** Mains lost or restored; a restore carries how long mains was off. */
export interface PowerEvent {
  at: number;
  kind: "lost" | "restored";
  soc: number | null;
  offMin?: number;
}

/** How far back the operator's log of outages and alarms goes. */
export const LOG_DAYS = 7;

export interface GridEvents {
  days: number;
  events: PowerEvent[];
}
