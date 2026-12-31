/* The inverter's measure points, by the names Deye gives them. */
import type { DeviceData } from "./contract";

/** The points more than one part of the app reads. */
export const POINT = {
  solarPower: "TotalSolarPower",
  loadPower: "TotalConsumptionPower",
  gridPower: "TotalGridPower",
  outputPower: "TotalInverterOutputPower",
  ratedPower: "RatedPower",
  gridFrequency: "GridFrequency",
  inverterTemperature: "AC Temperature",
  soc: "SOC",
  batteryPower: "BatteryPower",
  batteryVoltage: "BatteryVoltage",
  batteryTemperature: "Temperature- Battery",
  batteryCapacity: "BatteryRatedCapacity",
  batteryChargeVoltage: "BMSChargeVoltage",
} as const;

export const PHASES = ["L1", "L2", "L3"] as const;
export type PhaseName = (typeof PHASES)[number];

export const gridVoltageKey = (phase: PhaseName) => `GridVoltage${phase}` as const;
export const GRID_VOLTAGES: readonly string[] = PHASES.map(gridVoltageKey);

/** Deye's letters for the phases of the load, in the order of PHASES. */
export const LOAD_PHASES = ["A", "B", "C"] as const;
export const loadPhaseKey = (phase: (typeof LOAD_PHASES)[number]) => `LoadPhasePower${phase}` as const;

export const channelCurrentKey = (channel: number) => `BatteryCurrent${channel}`;
/** The battery channel whose current `key` is, or null for any other point. */
export const channelOf = (key: string): number | null => {
  const channel = /^BatteryCurrent(\d+)$/.exec(key)?.[1];
  return channel ? Number(channel) : null;
};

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

/** A share of 100, or null for a number that cannot be one. */
export const percent = (n: number | null | undefined): number | null => (n != null && n >= 0 && n <= 100 ? n : null);
