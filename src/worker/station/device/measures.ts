/* What the inverter's measure points say about the building, in the station's own names. */
import type { DeviceData, Reading } from "../../../shared/contract";
import { GRID_VOLTAGES, percent, POINT, readMeasures } from "../../../shared/measures";

/** The point behind each value. Watts and %, in Deye's signs: + import, + discharge. */
const POINTS = {
  genPower: POINT.solarPower,
  usePower: POINT.loadPower,
  gridPower: POINT.gridPower,
  battPower: POINT.batteryPower,
  soc: POINT.soc,
} as const;
/** No grid phase reads higher: such a number is a fault of the meter. */
const MAX_GRID_V = 1000;

export type Field = keyof typeof POINTS;
export const FIELDS = Object.keys(POINTS) as Field[];
export type Values = Partial<Record<Field, number | null>>;
export type Measured = Record<Field, number | null> & Pick<Reading, "gridV">;

/** Every point `measures` reads. */
export const MEASURE_POINTS: string[] = [...Object.values(POINTS), ...GRID_VOLTAGES];

/** `gridV` is the highest grid phase voltage, null when the inverter reports none. */
export function measures(points: DeviceData[]): Measured {
  const point = readMeasures(points),
    read = (field: Field) => point(POINTS[field]);
  const volts = GRID_VOLTAGES.map(point).filter((v) => v != null && v >= 0 && v < MAX_GRID_V) as number[];
  return {
    genPower: read("genPower"),
    usePower: read("usePower"),
    gridPower: read("gridPower"),
    battPower: read("battPower"),
    soc: percent(read("soc")),
    gridV: volts.length ? Math.max(...volts) : null,
  };
}
