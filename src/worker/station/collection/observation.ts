/* One reading from Deye's station and inverter answers: the inverter wins when it is
   fresh, the station fills what it lacks, and sources minutes apart are not mixed.
   The oldest contributing source bounds the reading's time. */
import type { DeviceSnapshot, Reading } from "../../../shared/contract";
import { MINUTE_S } from "../../../shared/durations";
import { isObservationTime, observedAtOf } from "../../../shared/freshness";
import { percent } from "../../../shared/measures";
import type { StationLatest } from "../../deye/station";
import { FIELDS, measures, type Field, type Values } from "../device/measures";

const SOURCE_WINDOW_S = 5 * MINUTE_S;

export type Observation = Omit<Reading, "observedAt"> & { observedAt: number | null; genPower: number | null };

const reports = (values: Values) => FIELDS.some((f) => values[f] != null);

/** The inverter's reading leaves nothing for the station to add: every value, recent enough. */
export function inverterSuffices(device: DeviceSnapshot | null, now: number): boolean {
  if (device == null || device.availability?.status === "offline" || now - device.collectionTime > SOURCE_WINDOW_S)
    return false;
  const values = measures(device.dataList);
  return FIELDS.every((field) => values[field] != null);
}

export function observation(station: StationLatest | null, device: DeviceSnapshot | null, now: number): Observation {
  const { gridV: volts, ...inverter } = measures(device?.dataList ?? []);
  const plant: Values = station ? { ...station, soc: percent(station.soc) } : {};

  const inverterAt =
    device &&
    device.availability?.status !== "offline" &&
    (volts != null || reports(inverter)) &&
    isObservationTime(device.collectionTime, now)
      ? device.collectionTime
      : null;
  const plantAt = station && reports(plant) && isObservationTime(station.at, now) ? station.at : null;
  const useInverter = inverterAt != null && inverterAt >= (plantAt ?? 0) - SOURCE_WINDOW_S;
  const usePlant = plantAt != null && plantAt >= (inverterAt ?? 0) - SOURCE_WINDOW_S;

  const fromInverter = (f: Field) => useInverter && inverter[f] != null;
  const fromPlant = (f: Field) => usePlant && !fromInverter(f) && plant[f] != null;
  const read = (f: Field) => (fromInverter(f) ? inverter[f] : fromPlant(f) ? plant[f] : null) ?? null;
  const gridV = useInverter ? volts : null;
  return {
    genPower: read("genPower"),
    usePower: read("usePower"),
    gridPower: read("gridPower"),
    battPower: read("battPower"),
    soc: read("soc"),
    gridV,
    observedAt: observedAtOf([
      { used: FIELDS.some(fromPlant), ts: plantAt },
      { used: gridV != null || FIELDS.some(fromInverter), ts: inverterAt },
    ]),
  };
}
