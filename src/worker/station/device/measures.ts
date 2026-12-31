/* What the inverter's measure points say about the building, in the station's own names. */
import type { DeviceData, Reading } from "../../../shared/contract";
import { readMeasures } from "../../../shared/measures";

/** The point behind each value. Watts and %, in Deye's signs: + import, + discharge. */
const POINTS = {
  genPower: "TotalSolarPower",
  usePower: "TotalConsumptionPower",
  gridPower: "TotalGridPower",
  battPower: "BatteryPower",
  soc: "SOC",
} as const;
const VOLTAGES = ["GridVoltageL1", "GridVoltageL2", "GridVoltageL3"];

export type Field = keyof typeof POINTS;
export const FIELDS = Object.keys(POINTS) as Field[];
export type Values = Partial<Record<Field, number | null>>;
export type Measured = Record<Field, number | null> & Pick<Reading, "gridV">;

/** Every point `measures` reads. */
export const MEASURE_POINTS: string[] = [...Object.values(POINTS), ...VOLTAGES];

export const percent = (n: number | null | undefined) => (n != null && n >= 0 && n <= 100 ? n : null);

/** `gridV` is the highest grid phase voltage, null when the inverter reports none. */
export function measures(points: DeviceData[]): Measured {
  const point = readMeasures(points),
    read = (field: Field) => point(POINTS[field]);
  const volts = VOLTAGES.map(point).filter((v) => v != null && v >= 0 && v < 1000) as number[];
  return {
    genPower: read("genPower"),
    usePower: read("usePower"),
    gridPower: read("gridPower"),
    battPower: read("battPower"),
    soc: percent(read("soc")),
    gridV: volts.length ? Math.max(...volts) : null,
  };
}
