/* What each job keeps between runs. */
import type { Sql } from "../storage/sql";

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

export function saveJob(sql: Sql, name: string, { next_run, state, last_run, last_error }: JobRow<unknown>): void {
  sql.run(
    `INSERT INTO jobs (name, next_run, state, last_run, last_error) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(name) DO UPDATE SET next_run = excluded.next_run, state = excluded.state, last_run = excluded.last_run, last_error = excluded.last_error`,
    name,
    next_run,
    JSON.stringify(state),
    last_run,
    last_error,
  );
}

/** Makes a job due at the next alarm. */
export function runSoon(sql: Sql, name: string): void {
  sql.run("UPDATE jobs SET next_run = 0 WHERE name = ?", name);
}
