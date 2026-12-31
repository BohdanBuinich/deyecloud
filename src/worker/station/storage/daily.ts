/* Station-local days: Deye's energy totals and the minutes without mains. Kept for ever. */
import type { DayTotals } from "../../../shared/contract";
import { ENERGY_FIELDS, type DayEnergy } from "../../deye/history";
import type { Sql } from "./sql";
import { upsert } from "./upsert";

const GRID_FIELDS = ["outage_min", "known_min"] as const;
export const DAY_FIELDS = [...ENERGY_FIELDS, ...GRID_FIELDS] as const;
export type DailyRow = { day: string } & Record<(typeof DAY_FIELDS)[number], number | null>;

export const DAILY_COLUMNS = ["day", ...DAY_FIELDS].join(", ");

/** Deye's running totals of a day: figures it leaves out keep their stored value. */
export const mergeEnergy = upsert("daily", "day", ENERGY_FIELDS, "merge");
/** Deye's certified totals of a day. */
export const replaceEnergy = upsert("daily", "day", ENERGY_FIELDS, "replace");
export const replaceGridMinutes = upsert("daily", "day", GRID_FIELDS, "replace");
/** A restored day: its known values win. */
export const mergeDay = upsert("daily", "day", DAY_FIELDS, "merge");

export const readDayTotals = (sql: Sql, day: string): DayTotals | null =>
  sql.one<DayTotals>("SELECT use, buy, charge, discharge FROM daily WHERE day = ?", day);

/** Stored energy of the days in [from, to). */
export const readEnergy = (sql: Sql, from: string, to: string): DayEnergy[] =>
  sql.all<DayEnergy>(
    `SELECT day, ${ENERGY_FIELDS.join(", ")} FROM daily WHERE day >= ? AND day < ? ORDER BY day`,
    from,
    to,
  );
