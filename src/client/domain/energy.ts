/* The energy the building used, by where it came from: the one place that decides it, for
   the hours of a day and for the totals of days and months. */
import type { DayTotals } from "../../shared/contract";
import { batteryFlow, JOULES_PER_KWH, overlapSeconds, sampleEnd, type Sample, type Span } from "../../shared/power";
import { share } from "./format";

/** kWh the building used from each source. */
export interface Energy {
  grid: number;
  batt: number;
}

export const NO_ENERGY: Energy = { grid: 0, batt: 0 };

export const used = ({ grid, batt }: Energy) => grid + batt;
/** 0…1 */
export const batteryShare = (energy: Energy) => share(energy.batt, used(energy));
export const addUp = (parts: readonly Energy[]): Energy =>
  parts.reduce((sum, { grid, batt }) => ({ grid: sum.grid + grid, batt: sum.batt + batt }), NO_ENERGY);

/** The energy as it is written: rounded so that the two sources add up to the total beside
 *  them. The smaller one keeps its own figure, the larger one takes the difference. */
export function roundedEnergy(energy: Energy, round: (kwh: number) => number): Energy {
  const total = round(used(energy)),
    small = round(Math.min(energy.grid, energy.batt)),
    large = round(Math.max(0, total - small));
  return energy.grid < energy.batt ? { grid: small, batt: large } : { grid: large, batt: small };
}

/** What fed the building (W) during the time one sample stands for. */
interface Supply {
  from: number;
  to: number;
  gridW: number;
  battW: number;
}

/** The battery's power (W, + discharge / − charge). Off mains it carries the whole load,
 *  whatever its own reading says: the inverter reads the two at slightly different moments,
 *  and they part by kilowatts when a motor starts. */
export const batteryPower = <W extends number | null>(loadW: W, battW: W, on: boolean | null): W =>
  on === false ? (loadW ?? battW) : battW;

/** The part of the load the battery carries. On mains it gives what it discharges. */
const fromBattery = (useW: number, battW: number, on: boolean | null): number =>
  on === false || batteryFlow(battW) === "discharging" ? Math.min(useW, batteryPower(useW, battW, on)) : 0;

/** Each sample with its sources. The grid state comes from the day's stretches, which
 *  change only at a sample, so an hour's bar always agrees with the outage behind it. */
export function supplies(samples: readonly Sample[], stretches: readonly Span[]): Supply[] {
  return samples.map(({ ts, use_power, batt_power }, i) => {
    const on = stretches.find(({ from, to }) => from <= ts && ts < to)?.on ?? null;
    const useW = Math.max(0, use_power ?? 0),
      battW = fromBattery(useW, batt_power ?? 0, on);
    return { from: ts, to: sampleEnd(samples, i), gridW: useW - battW, battW };
  });
}

/** Energy used inside [from, to). */
export function energyBetween(flows: readonly Supply[], from: number, to: number): Energy {
  const energy = { grid: 0, batt: 0 };
  for (const flow of flows) {
    const seconds = overlapSeconds(flow, from, to);
    if (!seconds) continue;
    energy.grid += (flow.gridW * seconds) / JOULES_PER_KWH;
    energy.batt += (flow.battW * seconds) / JOULES_PER_KWH;
  }
  return energy;
}

/** Deye's totals of a day or a month by source; null when it gave no use. What the battery
 *  did not give came from the grid, but never more than was bought: the totals are whole
 *  kWh, and the rest that rounding leaves on a day off mains is not the grid's. */
export function energyOfTotals({ use, buy, discharge }: Pick<DayTotals, "use" | "buy" | "discharge">): Energy | null {
  if (use == null) return null;
  const total = Math.max(0, use),
    rest = Math.max(0, total - Math.max(0, discharge ?? 0));
  const grid = Math.min(rest, Math.max(0, buy ?? rest));
  return { grid, batt: total - grid };
}
