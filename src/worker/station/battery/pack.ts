/* What the battery holds, and the charge the inverter stops at. */
import { DEFAULT_CUTOFF_SOC, type BatteryHealth, type DeviceSnapshot } from "../../../shared/contract";
import { POINT, readMeasures } from "../../../shared/measures";

/** A lithium iron phosphate cell is charged to 3.6 V and rated at 3.2 V. */
const NOMINAL_PER_CHARGE_V = 3.2 / 3.6;
/** Deye's shutdown level above this is not one an inverter would use. */
const MAX_DEYE_CUTOFF = 60;

/** The energy the BMS rates its pack at (kWh): amp-hours at the nominal voltage. */
export function ratedEnergy(inverter: Pick<DeviceSnapshot, "dataList"> | null): number | null {
  const read = readMeasures(inverter?.dataList ?? []);
  const kwh =
    ((read(POINT.batteryCapacity) ?? 0) * (read(POINT.batteryChargeVoltage) ?? 0) * NOMINAL_PER_CHARGE_V) / 1000;
  return kwh > 0 ? Math.round(kwh * 10) / 10 : null;
}

/** What the battery holds (kWh): the operator's setting, else what past discharges measured,
 *  else the BMS's rating, which counts only where a single inverter stands for the station. */
export const packCapacity = (
  operator: number | null,
  measured: Pick<BatteryHealth, "capKwh"> | null,
  ratedKwh: number | null,
): number | null => operator ?? measured?.capKwh ?? ratedKwh;

/** The charge the inverter shuts down at: Deye's battery settings when this account may read
 *  them, else the operator's setting, else DEFAULT_CUTOFF_SOC. */
export const cutoffCharge = (deye: number | null, operator: number | null): number =>
  (deye != null && deye <= MAX_DEYE_CUTOFF ? deye : operator) ?? DEFAULT_CUTOFF_SOC;
