import type { DeviceData } from "../../shared/contract";

/** A measure point's number, or null when the inverter did not give one. */
export type Measures = (key: string) => number | null;

export function readMeasures(points: readonly DeviceData[]): Measures {
  const values = new Map(points.map(({ key, value }) => [key, value]));
  return (key) => {
    const value = values.get(key)?.trim();
    const n = value ? Number(value) : NaN;
    return Number.isFinite(n) ? n : null;
  };
}
