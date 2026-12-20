/* The building's state as the station reports it to pages and the bot. */
import * as v from "valibot";

const num = v.nullable(v.number());

export const Reading = v.object({
  observedAt: v.number(),    // the inverter's own measurement time (unix s)
  soc: v.number(),           // 0 when unknown, see socKnown
  socKnown: v.boolean(),
  battPower: num,            // W, + discharge / − charge
  usePower: num,             // W, building load
  gridPower: num,            // W, + import / − export
  gridV: num,                // highest grid phase voltage
});
export type Reading = v.InferOutput<typeof Reading>;

export const Power = v.object({
  at: v.number(),
  on: v.nullable(v.boolean()),  // mains present in the newest known span
  since: num,                   // when that state began
  sinceSoc: num,                // charge at that moment
  avgBattW: num,                // battery power over the last 15 min (+ discharge)
  fault: v.boolean(),
  alerts: v.number(),
});
export type Power = v.InferOutput<typeof Power>;

export const Status = v.object({
  reading: v.nullable(Reading),
  power: Power,
  battery: v.object({ capKwh: num, floorSoc: num }),
  lowSoc: v.number(),
  station: v.object({ name: v.nullable(v.string()), address: v.nullable(v.string()) }),
});
export type Status = v.InferOutput<typeof Status>;
