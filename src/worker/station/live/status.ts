/* The status pages are shown, from what the station has stored. */
import { getBuildingStatus } from "../../../shared/buildingStatus";
import { isFault, NO_FORECAST, type Forecast, type Status } from "../../../shared/contract";
import { DAY_S } from "../../../shared/durations";
import { batteryForecast } from "../battery/forecast";
import { cutoffCharge, packCapacity, ratedEnergy } from "../battery/pack";
import { readReading } from "../collection/store";
import type { StationEnv } from "../config";
import { hasOneInverter, readDevice } from "../device/snapshot";
import { gridNow } from "../grid/now";
import { readLearned } from "../jobs/battery";
import { readDeyeCutoff } from "../jobs/cutoff";
import { readSettings } from "../settings";
import { readSamples } from "../storage/samples";
import type { Sql } from "../storage/sql";

export function buildStatus(sql: Sql, env: StationEnv, now: number): Status {
  const settings = readSettings(sql),
    reading = readReading(sql),
    grid = gridNow(sql);
  const device = readDevice(sql, now),
    alarms = device?.alarms?.active ?? [];

  function forecast(): Forecast {
    const { freshness, observedAt, charge: soc, gridOn: measured } = getBuildingStatus(reading, now);
    const gridOn = measured ?? grid.on;
    if (freshness !== "current" || observedAt == null || soc == null || gridOn == null) return NO_FORECAST;
    const { health, margin, chargeTimes } = readLearned(sql);
    const ratedKwh = hasOneInverter(sql) ? (ratedEnergy(device) ?? health?.ratedKwh ?? null) : null;
    return batteryForecast({
      observedAt,
      soc,
      gridOn,
      margin,
      chargeTimes,
      samples: readSamples(sql, observedAt - DAY_S, observedAt + 1),
      capKwh: packCapacity(settings.capKwh, health, ratedKwh),
      cutoffSoc: cutoffCharge(readDeyeCutoff(sql), settings.cutoffSoc),
    });
  }

  return {
    reading,
    grid,
    forecast: forecast(),
    lowSoc: settings.lowSoc,
    alarms: { count: alarms.length, fault: alarms.some(isFault) },
    station: { name: env.BUILDING_NAME || null, address: env.BUILDING_ADDRESS || null },
  };
}
