/* What the battery holds, and the charge the inverter stops at. */
import { DEFAULT_CUTOFF_SOC, type DeviceSnapshot } from "../../../shared/contract";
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

/** The charge the inverter shuts down at: Deye's battery settings when this account may read
 *  them, else the operator's setting, else DEFAULT_CUTOFF_SOC. */
export const cutoffCharge = (deye: number | null, operator: number | null): number =>
  (deye != null && deye <= MAX_DEYE_CUTOFF ? deye : operator) ?? DEFAULT_CUTOFF_SOC;
