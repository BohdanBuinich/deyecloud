/* Deye's energy totals of the station's days. */
import * as v from "valibot";
import { addDays, calendarDayMs, monthBounds } from "../../shared/siteTime";
import type { Deye } from "./client";
import { list, Num } from "./values";

/** Figures (kWh) of a day, by the name the station stores them under. */
export const ENERGY_FIELDS = ["gen", "use", "buy", "sell", "charge", "discharge"] as const;
type EnergyField = (typeof ENERGY_FIELDS)[number];

export type DayEnergy = { day: string } & Record<EnergyField, number | null>;
/** A day of Deye's month list, with every figure. */
export type CertifiedDay = { day: string } & Record<EnergyField, number>;

const DayItem = v.pipe(
  v.object({
    year: v.number(),
    month: v.number(),
    day: v.number(),
    generationValue: Num,
    consumptionValue: Num,
    purchaseValue: Num,
    gridValue: Num,
    chargeValue: Num,
    dischargeValue: Num,
  }),
  v.transform((x): DayEnergy => ({
    day: [String(x.year).padStart(4, "0"), String(x.month).padStart(2, "0"), String(x.day).padStart(2, "0")].join("-"),
    gen: x.generationValue,
    use: x.consumptionValue,
    buy: x.purchaseValue,
    sell: x.gridValue,
    charge: x.chargeValue,
    discharge: x.dischargeValue,
  })),
  v.check(({ day }) => calendarDayMs(day) != null, "must name a real day"),
);

const isWhole = (energy: DayEnergy): energy is CertifiedDay =>
  ENERGY_FIELDS.every((field) => energy[field] != null && energy[field] >= 0);

/** `granularity` 2 is one item a day. */
async function days(deye: Deye, [startAt, endAt]: [string, string]): Promise<DayEnergy[]> {
  const { stationDataItems } = await deye.call(
    "/station/history",
    { stationId: deye.stationId, granularity: 2, startAt, endAt },
    v.object({ stationDataItems: list(DayItem) }),
  );
  return stationDataItems;
}

/** Deye wants a range of two days: the day and the next one, or the previous one on a month's
 *  last day. Its documentation excludes the end; the API includes it (checked in December 2026). */
export function dayRange(day: string): [string, string] {
  const next = addDays(day, 1);
  return next.slice(0, 7) === day.slice(0, 7) ? [day, next] : [addDays(day, -1), day];
}

/** The totals of `day`, or null when Deye has none for it yet. */
export async function dayTotals(deye: Deye, day: string): Promise<DayEnergy | null> {
  const energy = (await days(deye, dayRange(day))).find((item) => item.day === day);
  return energy && ENERGY_FIELDS.some((field) => energy[field] != null) ? energy : null;
}

/** Deye's certified list of a month. A repeated day or one of another month makes the whole
 *  answer unusable; a day that misses a figure is left out. */
export async function monthTotals(deye: Deye, month: string): Promise<CertifiedDay[]> {
  const [first, next] = monthBounds(month);
  const listed = await days(deye, [first, addDays(next, -1)]);
  const seen = new Set<string>();
  for (const { day } of listed) {
    if (!day.startsWith(`${month}-`)) throw new Error(`Deye listed ${day} in ${month}`);
    if (seen.has(day)) throw new Error(`Deye listed ${day} twice`);
    seen.add(day);
  }
  return listed.filter(isWhole);
}
