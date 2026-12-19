/* One reading from Deye's station and inverter answers: the inverter wins when it is
   fresh, the station fills what it lacks, and sources minutes apart are not mixed.
   The oldest contributing source bounds the reading's time. */
import type { DeviceData, DeviceSnapshot } from "../../shared/deviceTypes";
import { isObservationTimeValid, observedAtOf } from "../../shared/freeze";
import { pointValue, type StationLatest } from "../deye/api";

const SOURCE_WINDOW_S = 5 * 60;

export interface Observation {
  genPower: number | null;
  usePower: number | null;
  gridPower: number | null;
  battPower: number | null;   // W, + discharge / − charge
  gridV: number | null;       // highest grid phase voltage
  soc: number;                // 0 when unknown (see socKnown)
  socKnown: boolean;
  observedAt: number | null;
}

/** Highest grid phase voltage the inverter reports, or null when it reports none. */
export function gridVoltage(points: DeviceData[] | undefined): number | null {
  let best: number | null = null;
  for (const p of points ?? []) {
    if (!/^GridVoltage(L[1-3])?$/.test(p.key)) continue;
    const v = pointValue(p.value);
    if (v != null && v >= 0 && v < 1000) best = best == null ? v : Math.max(best, v);
  }
  return best;
}

const charge = (n?: number) => n != null && n >= 0 && n <= 100 ? n : undefined;

export function observation(station: StationLatest | null, device: DeviceSnapshot | null, now: number): Observation {
  const points = new Map(device?.dataList.map(({ key, value }) => [key, pointValue(value)]));
  const fromDevice = { genPower: points.get("TotalSolarPower"), usePower: points.get("TotalConsumptionPower"),
    gridPower: points.get("TotalGridPower"), battPower: points.get("BatteryPower"), soc: charge(points.get("SOC")) };
  const fromStation = station && { ...station, soc: charge(station.soc) };
  const voltage = gridVoltage(device?.dataList);
  const fields = Object.keys(fromDevice) as (keyof typeof fromDevice)[];
  const stationAt = fromStation && fields.some((k) => fromStation[k] != null) && isObservationTimeValid(fromStation.at, now) ? fromStation.at : null;
  const deviceAt = device && device.availability?.status !== "offline" && (voltage != null || fields.some((k) => fromDevice[k] != null))
    && isObservationTimeValid(device.collectionTime, now) ? device.collectionTime : null;
  const useDevice = deviceAt != null && (stationAt == null || deviceAt >= stationAt - SOURCE_WINDOW_S);
  const useStation = stationAt != null && (deviceAt == null || stationAt >= deviceAt - SOURCE_WINDOW_S);
  const gridV = useDevice ? voltage : null;
  let stationUsed = false, deviceUsed = gridV != null;
  const read = (key: keyof typeof fromDevice) => {
    const d = useDevice ? fromDevice[key] : undefined;
    if (d != null) { deviceUsed = true; return d; }
    const s = useStation ? fromStation?.[key] : undefined;
    if (s != null) { stationUsed = true; return s; }
    return null;
  };
  const genPower = read("genPower"), usePower = read("usePower"), gridPower = read("gridPower"), battPower = read("battPower"), soc = read("soc");
  return { genPower, usePower, gridPower, battPower, gridV, soc: soc ?? 0, socKnown: soc != null,
    observedAt: observedAtOf([{ used: stationUsed, ts: stationAt }, { used: deviceUsed, ts: deviceAt }]) };
}
