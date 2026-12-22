/* One reading from Deye's station and inverter answers: the inverter wins when it is
   fresh, the station fills what it lacks, and sources minutes apart are not mixed.
   The oldest contributing source bounds the reading's time. */
import type { DeviceData, DeviceSnapshot, Reading } from "../../../shared/contract";
import { isObservationTime, observedAtOf } from "../../../shared/freshness";
import type { StationLatest } from "../../deye/station";
import { number } from "../../deye/values";

const SOURCE_WINDOW_S = 5 * 60;

export type Observation = Omit<Reading, "observedAt"> & { observedAt: number | null; genPower: number | null };

/** What both sources can report. */
const FIELDS = ["genPower", "usePower", "gridPower", "battPower", "soc"] as const;
type Field = typeof FIELDS[number];
type Values = Partial<Record<Field, number | null>>;

/** Highest grid phase voltage the inverter reports, or null when it reports none. */
function gridVoltage(points: DeviceData[]): number | null {
  const volts = points.filter((p) => /^GridVoltage(L[1-3])?$/.test(p.key)).map((p) => number(p.value))
    .filter((v): v is number => v != null && v >= 0 && v < 1000);
  return volts.length ? Math.max(...volts) : null;
}

const percent = (n: number | null | undefined) => (n != null && n >= 0 && n <= 100 ? n : null);

function inverterValues(points: DeviceData[]): Values {
  const values = new Map(points.map(({ key, value }) => [key, number(value)]));
  return { genPower: values.get("TotalSolarPower"), usePower: values.get("TotalConsumptionPower"),
    gridPower: values.get("TotalGridPower"), battPower: values.get("BatteryPower"), soc: percent(values.get("SOC")) };
}

const reports = (values: Values) => FIELDS.some((f) => values[f] != null);

/** The inverter's reading leaves nothing for the station to add: every value, recent enough. */
export function inverterSuffices(device: DeviceSnapshot | null, now: number): boolean {
  if (device == null || device.availability?.status === "offline" || now - device.collectionTime > SOURCE_WINDOW_S) return false;
  const values = inverterValues(device.dataList);
  return FIELDS.every((field) => values[field] != null);
}

export function observation(station: StationLatest | null, device: DeviceSnapshot | null, now: number): Observation {
  const inverter = inverterValues(device?.dataList ?? []);
  const plant: Values = station ? { ...station, soc: percent(station.soc) } : {};
  const volts = gridVoltage(device?.dataList ?? []);

  const inverterAt = device && device.availability?.status !== "offline" && (volts != null || reports(inverter))
    && isObservationTime(device.collectionTime, now) ? device.collectionTime : null;
  const plantAt = station && reports(plant) && isObservationTime(station.at, now) ? station.at : null;
  const useInverter = inverterAt != null && inverterAt >= (plantAt ?? 0) - SOURCE_WINDOW_S;
  const usePlant = plantAt != null && plantAt >= (inverterAt ?? 0) - SOURCE_WINDOW_S;

  const fromInverter = (f: Field) => useInverter && inverter[f] != null;
  const fromPlant = (f: Field) => usePlant && !fromInverter(f) && plant[f] != null;
  const read = (f: Field) => (fromInverter(f) ? inverter[f] : fromPlant(f) ? plant[f] : null) ?? null;
  const gridV = useInverter ? volts : null;
  return {
    genPower: read("genPower"), usePower: read("usePower"), gridPower: read("gridPower"), battPower: read("battPower"), soc: read("soc"), gridV,
    observedAt: observedAtOf([
      { used: FIELDS.some(fromPlant), ts: plantAt },
      { used: gridV != null || FIELDS.some(fromInverter), ts: inverterAt },
    ]),
  };
}
