/* What the station learns about its battery, once a day, from the stored samples: its wear,
   how far off the forecast usually is, and how long each percent of a charge takes. */
import { WEAR_DAYS, type BatteryHealth } from "../../../shared/contract";
import { DAY_S } from "../../../shared/durations";
import { chargeTimes, type ChargeTimes } from "../battery/charging";
import { withoutGlitches } from "../battery/glitches";
import { batteryHealth } from "../battery/health";
import { runtimeMargin } from "../battery/margin";
import { packCapacity, ratedEnergy } from "../battery/pack";
import { hasOneInverter, readDevice } from "../device/snapshot";
import { readSettings } from "../settings";
import { readSamples } from "../storage/samples";
import type { Sql } from "../storage/sql";
import { BATTERY_JOB, readJob } from "./store";
import type { Job } from "./types";

/** The forecast follows how the building lives now, not two months ago. */
const FORECAST_DAYS = 14;

export interface Learned {
  health: BatteryHealth | null;
  /** The share of the runtime the forecast misses by; null while there is too little history. */
  margin: number | null;
  chargeTimes: ChargeTimes;
}

const NOTHING: Learned = { health: null, margin: null, chargeTimes: {} };

export const batteryJob: Job<Learned> = {
  name: BATTERY_JOB,
  initial: NOTHING,
  async run({ sql, now, zone }, before) {
    const samples = withoutGlitches(readSamples(sql, now - WEAR_DAYS * DAY_S, now));
    const recent = samples.filter(({ ts }) => ts >= now - FORECAST_DAYS * DAY_S);
    const ratedKwh = hasOneInverter(sql) ? ratedEnergy(readDevice(sql, now)) : null;
    const health = batteryHealth(samples, ratedKwh, WEAR_DAYS, zone);
    const capKwh = packCapacity(readSettings(sql).capKwh, health, ratedKwh);
    return {
      // A percent no recent charge went through keeps what an earlier one taught.
      state: {
        health,
        margin: capKwh && runtimeMargin(recent, capKwh),
        chargeTimes: { ...before.chargeTimes, ...chargeTimes(recent) },
      },
      next: now + DAY_S,
    };
  },
};

export const readLearned = (sql: Sql): Learned => readJob<Learned>(sql, BATTERY_JOB)?.state ?? NOTHING;
