/* One reading from Deye's station and inverter answers: the inverter wins when it is
   fresh, the station fills what it lacks, and sources minutes apart are not mixed. */
import type { DeviceSnapshot } from "../../shared/deviceTypes";
import { isObservationTimeValid, observedAtOf } from "../../shared/freeze";
import { gridVoltage } from "../buildingPower";
import { pointValue, type stationLatest } from "../deye";

const SOURCE_WINDOW_S = 5 * 60;

export type StationReading = Awaited<ReturnType<typeof stationLatest>>;
export type Observation = ReturnType<typeof observation>;

export function observation(station: StationReading | null, device: DeviceSnapshot | null, now: number) {
  const charge = (n?: number) => n != null && n >= 0 && n <= 100 ? n : undefined;
  const points = new Map(device?.dataList.map(({ key, value }) => [key, pointValue(value)]));
  const fromDevice = { genPower: points.get("TotalSolarPower"), usePower: points.get("TotalConsumptionPower"),
    gridPower: points.get("TotalGridPower"), battPower: points.get("BatteryPower"), soc: charge(points.get("SOC")) };
  const fromStation = station && { ...station, soc: charge(station.soc) };
  const voltage = gridVoltage(device?.dataList);
  const fields = Object.keys(fromDevice) as (keyof typeof fromDevice)[];
  const stationAt = fromStation && fields.some((key) => fromStation[key] != null) && isObservationTimeValid(fromStation.at, now)
    ? fromStation.at : null;
  const deviceAt = device && device.availability?.status !== "offline" && (voltage != null || fields.some((key) => fromDevice[key] != null))
    && isObservationTimeValid(device.collectionTime, now) ? device.collectionTime : null;
  const useDevice = deviceAt != null && (stationAt == null || deviceAt >= stationAt - SOURCE_WINDOW_S);
  const useStation = stationAt != null && (deviceAt == null || stationAt >= deviceAt - SOURCE_WINDOW_S);
  const gridV = useDevice ? voltage : null;
  let stationUsed = false, deviceUsed = gridV != null;
  const read = (key: keyof typeof fromDevice) => {
    const deviceValue = useDevice ? fromDevice[key] : undefined;
    if (deviceValue != null) { deviceUsed = true; return deviceValue; }
    const stationValue = useStation ? fromStation?.[key] : undefined;
    if (stationValue != null) { stationUsed = true; return stationValue; }
    return null;
  };
  const genPower = read("genPower"), usePower = read("usePower"), gridPower = read("gridPower"), battPower = read("battPower"), soc = read("soc");
  return { genPower, usePower, gridPower, battPower, gridV, soc: soc ?? 0, socKnown: soc != null,
    genTotal: useDevice ? points.get("TotalActiveProduction") ?? null : null,
    observedAt: observedAtOf([{ used: stationUsed, ts: stationAt }, { used: deviceUsed, ts: deviceAt }]) };
}
