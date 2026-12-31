/* What each job keeps between runs. */
import type { Sql } from "../storage/sql";
import { upsert } from "../storage/upsert";

/** The battery job's name: the settings make it due, and importing the job there would be a cycle. */
export const BATTERY_JOB = "battery";

interface JobRow<S> {
  next_run: number;
  state: S | null;
  last_run: number | null;
  last_error: string | null;
}

export function readJob<S>(sql: Sql, name: string): JobRow<S> | null {
  const row = sql.one<JobRow<string>>("SELECT next_run, state, last_run, last_error FROM jobs WHERE name = ?", name);
  return row && { ...row, state: row.state == null ? null : (JSON.parse(row.state) as S | null) };
}

const storeJob = upsert("jobs", "name", ["next_run", "state", "last_run", "last_error"], "replace");

export function saveJob(sql: Sql, name: string, row: JobRow<unknown>): void {
  storeJob(sql, { ...row, name, state: JSON.stringify(row.state) });
}

/** Makes a job due at the next alarm. */
export function runSoon(sql: Sql, name: string): void {
  sql.run("UPDATE jobs SET next_run = 0 WHERE name = ?", name);
}
