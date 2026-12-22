/* Deye's history of the station: five-minute frames of a day, energy totals of days. */
import { addDays, calendarDayMs, monthBounds } from "../../shared/siteTime";
import type { Deye } from "./client";
import { object } from "./envelope";
import { number, seconds } from "./values";

/** What one item of a history answer stands for. */
const GRANULARITY = { frames: 1, days: 2 } as const;

/** The items of a history answer, or null when it has no list. */
async function historyItems(deye: Deye, granularity: keyof typeof GRANULARITY, startAt: string, endAt: string) {
  const { stationDataItems } = await deye.call("/station/history",
    { stationId: deye.stationId, granularity: GRANULARITY[granularity], startAt, endAt });
  return Array.isArray(stationDataItems) ? stationDataItems.map(object) : null;
}

/* ── A day's course ── */

export interface Frame { ts: number; gen: number | null; use: number | null; grid: number | null; batt: number | null; soc: number | null }

export async function dayFrames(deye: Deye, day: string): Promise<Frame[]> {
  return (await historyItems(deye, "frames", day, day) ?? []).flatMap((x) => {
    const ts = seconds(x.timeStamp);
    return ts == null ? [] : [{ ts, gen: number(x.generationPower), use: number(x.consumptionPower),
      grid: number(x.wirePower ?? x.gridPower), batt: number(x.batteryPower), soc: number(x.batterySOC) }];
  });
}

/* ── Energy totals ── */

/** Deye's energy figures (kWh) by the name the station stores them under. */
const ENERGY = { gen: "generationValue", use: "consumptionValue", buy: "purchaseValue", sell: "gridValue", charge: "chargeValue", discharge: "dischargeValue" } as const;
type EnergyField = keyof typeof ENERGY;
export const ENERGY_FIELDS = Object.keys(ENERGY) as EnergyField[];

export type DayEnergy = { day: string } & Record<EnergyField, number | null>;
/** A day of Deye's month list, with every figure. */
export type CertifiedDay = { day: string } & Record<EnergyField, number>;

const energyOf = (item: Record<string, unknown>) =>
  Object.fromEntries(ENERGY_FIELDS.map((field) => [field, number(item[ENERGY[field]])])) as Record<EnergyField, number | null>;

const isWhole = (energy: DayEnergy): energy is CertifiedDay => ENERGY_FIELDS.every((field) => energy[field] != null && energy[field] >= 0);

/** The date of a day item, or null when it does not name a real one. */
function itemDay({ year, month, day }: Record<string, unknown>): string | null {
  const label = [String(year).padStart(4, "0"), String(month).padStart(2, "0"), String(day).padStart(2, "0")].join("-");
  return calendarDayMs(label) == null ? null : label;
}

/** Deye wants a two-day range: the day and the next one, or the previous one on a month's last day. */
export function dayRange(day: string): [string, string] {
  const next = addDays(day, 1);
  return next.slice(0, 7) === day.slice(0, 7) ? [day, next] : [addDays(day, -1), day];
}

/** The totals of `day`, or null when Deye has none for it yet. */
export async function dayTotals(deye: Deye, day: string): Promise<DayEnergy | null> {
  const item = (await historyItems(deye, "days", ...dayRange(day)))?.find((x) => itemDay(x) === day);
  const energy = item && energyOf(item);
  return energy && Object.values(energy).some((x) => x != null) ? { day, ...energy } : null;
}

/** Deye's certified list of a month, read strictly: a duplicate or foreign date makes the
 *  whole answer unusable; a day that misses a figure is left out. */
export async function monthTotals(deye: Deye, month: string): Promise<CertifiedDay[]> {
  const [first, next] = monthBounds(month);
  const items = await historyItems(deye, "days", first, addDays(next, -1));
  if (!items) throw new Error(`Deye gave no day list for ${month}`);
  const seen = new Set<string>();
  return items.flatMap((item) => {
    const day = itemDay(item);
    if (!day?.startsWith(`${month}-`)) throw new Error(`Deye listed ${day ?? "an item without a date"} in ${month}`);
    if (seen.has(day)) throw new Error(`Deye listed ${day} twice`);
    seen.add(day);
    const energy = { day, ...energyOf(item) };
    return isWhole(energy) ? [energy] : [];
  });
}
