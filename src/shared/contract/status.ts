/* The building's state as the station reports it to pages. */
import * as v from "valibot";

const num = v.nullable(v.number());

/** The charge the inverter shuts down at, when neither Deye nor the operator says. */
export const DEFAULT_CUTOFF_SOC = 10;

export const Reading = v.object({
  observedAt: v.number(),    // the inverter's own measurement time (unix s)
  soc: num,                  // battery charge, %
  battPower: num,            // W, + discharge / − charge
  usePower: num,             // W, building load
  gridPower: num,            // W, + import / − export
  gridV: num,                // highest grid phase voltage
});
export type Reading = v.InferOutput<typeof Reading>;

/** What the station expects of the battery. Null = no honest answer, or not the case now. */
export const Forecast = v.object({
  /** Off mains: when the battery reaches the charge the inverter shuts down at, at the earliest and at the latest. */
  empty: v.nullable(v.object({ cutoffSoc: v.number(), from: v.number(), to: v.number() })),
  /** Charging: when the battery is full. */
  full: num,
  /** On mains: how long the battery would carry the building. */
  reserveHours: num,
});
export type Forecast = v.InferOutput<typeof Forecast>;
export const NO_FORECAST: Forecast = { empty: null, full: null, reserveHours: null };

export const Status = v.object({
  reading: v.nullable(Reading),
  /** The newest known grid state and when it began. */
  grid: v.object({ on: v.nullable(v.boolean()), since: num }),
  forecast: Forecast,
  /** The charge below which the battery counts as low. */
  lowSoc: v.number(),
  /** The inverter's active alarms, and whether one of them is a fault. */
  alarms: v.object({ count: v.number(), fault: v.boolean() }),
  station: v.object({ name: v.nullable(v.string()), address: v.nullable(v.string()) }),
});
export type Status = v.InferOutput<typeof Status>;
