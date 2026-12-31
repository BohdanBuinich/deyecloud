/* Stored history on the wire: energy (kWh) and minutes without mains, by day and by month. */

/** What one request of the history covers. */
export const PERIODS = ["day", "month", "year"] as const;
export type Period = (typeof PERIODS)[number];

interface PeriodTotals {
  use: number | null;
  buy: number | null;
  charge: number | null;
  discharge: number | null;
  outage_min: number | null;
  /** Minutes the grid state is known for. */
  known_min: number | null;
}

export interface MonthRow extends PeriodTotals {
  day: string;
}
/** `days` is coverage: how many day rows the month has (a mid-month install, a hole). */
export interface YearRow extends PeriodTotals {
  month: string;
  days: number;
}

export interface MonthHistory {
  date: string;
  points: MonthRow[];
}
export interface YearHistory {
  date: string;
  points: YearRow[];
}
