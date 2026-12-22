/* A stored month against Deye's month list, its certified record. */
import { addDays, monthBounds } from "../../../shared/siteTime";
import { ENERGY_FIELDS, monthTotals, type CertifiedDay, type DayEnergy } from "../../deye/api";
import type { Deye } from "../../deye/client";
import { readEnergy, replaceEnergy } from "../storage/daily";
import type { Sql } from "../storage/sql";

/** Deye reports in 0.1 kWh steps. */
const TOLERANCE_KWH = 0.05;

/** A day of zeros is a placeholder: Deye has not worked it out yet. */
const hasFigures = (day: CertifiedDay) => ENERGY_FIELDS.some((f) => day[f] > 0);

/** Deye's days before `today` that are missing here or stored with other figures. */
export function monthDiff(certified: CertifiedDay[], stored: DayEnergy[], today: string): CertifiedDay[] {
  const storedDays = new Map(stored.map((row) => [row.day, row]));
  return certified.filter((day) => {
    if (day.day >= today || !hasFigures(day)) return false;
    const row = storedDays.get(day.day);
    return !row || ENERGY_FIELDS.some((f) => Math.abs((row[f] ?? 0) - day[f]) > TOLERANCE_KWH);
  });
}

/** Days Deye has no figures for, from the month's first known day until `today`. A stored figure
 *  Deye does not confirm may be a stale live reading, so it does not close the gap. */
export function monthGaps(certified: CertifiedDay[], stored: DayEnergy[], month: string, today: string): string[] {
  const confirmed = new Set(certified.filter(hasFigures).map(({ day }) => day));
  const [first, next] = monthBounds(month);
  const end = today < next ? today : next;
  const known = [...certified, ...stored].map(({ day }) => day).filter((day) => day >= first && day < end).sort();
  const gaps: string[] = [];
  for (let day = known[0] ?? end; day < end; day = addDays(day, 1)) if (!confirmed.has(day)) gaps.push(day);
  return gaps;
}

/** Compares a month with Deye's list and, with `write`, stores Deye's figures for the days that differ. */
export async function refreshMonth(sql: Sql, deye: Deye, month: string, today: string, { write }: { write: boolean }) {
  const certified = await monthTotals(deye, month);
  const stored = readEnergy(sql, ...monthBounds(month));
  const differing = monthDiff(certified, stored, today);
  if (write) sql.tx(() => { for (const day of differing) replaceEnergy(sql, day); });
  return {
    month,
    deyeDays: certified.length,
    changes: differing.map((after) => ({ day: after.day, before: stored.find((row) => row.day === after.day) ?? null, after })),
    gaps: monthGaps(certified, stored, month, today),
  };
}
