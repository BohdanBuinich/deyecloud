/* Stored history as pages are given it: a day with its samples, a month by day, a year by month. */
import { dayPatch, type DayPatch, type MonthRow, type YearRow } from "../../../shared/contract";
import { dayBounds, monthBounds } from "../../../shared/siteTime";
import { dayGrid } from "../grid/spans";
import { readDayTotals } from "../storage/daily";
import { readSamples } from "../storage/samples";
import type { Sql } from "../storage/sql";

/** Samples of `date` from `since` on (all of them when null), with the day's grid and totals. */
export function readPatch(sql: Sql, date: string, zone: string, since: number | null = null): DayPatch {
  const [start, end] = dayBounds(date, zone);
  const points = readSamples(sql, Math.max(start, since ?? start), end);
  return dayPatch({ date, points, grid: dayGrid(sql, date, zone), totals: readDayTotals(sql, date) }, since);
}

export const readMonth = (sql: Sql, date: string): MonthRow[] =>
  sql.all<MonthRow>(
    "SELECT day, use, buy, charge, discharge, outage_min, known_min FROM daily WHERE day >= ? AND day < ? ORDER BY day",
    ...monthBounds(date),
  );

export function readYear(sql: Sql, date: string): YearRow[] {
  const year = Number(date.slice(0, 4));
  return sql.all<YearRow>(
    `SELECT substr(day, 1, 7) AS month, SUM(use) AS use, SUM(buy) AS buy, SUM(charge) AS charge, SUM(discharge) AS discharge,
      COUNT(*) AS days, SUM(outage_min) AS outage_min, SUM(known_min) AS known_min
    FROM daily WHERE day >= ? AND day < ? GROUP BY month ORDER BY month`,
    `${year}-01-01`,
    `${year + 1}-01-01`,
  );
}
