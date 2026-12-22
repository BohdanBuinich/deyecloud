/* Periodic work, run after each collection. Every job keeps its state and next run in
   `jobs`; a job that throws records the error and is tried again in ten minutes, and
   never stops the others. */
import type { BatteryHealth } from "../../../shared/contract";
import type { BatteryConfig } from "../../deye/live";
import { errorText } from "../../errorText";
import { batteryJob } from "./battery";
import { batteryConfigJob } from "./batteryConfig";
import { GAP_GIVE_UP_S, gapJob, type PendingGap } from "./gap";
import { monthJob } from "./month";
import { pruneJob } from "./prune";
import { settleJob } from "./settle";
import type { Sql } from "../storage/sql";
import type { Job, JobContext } from "./types";

export type { Job, JobContext } from "./types";

export const JOBS: Job<any>[] = [pruneJob, gapJob, settleJob, monthJob, batteryJob, batteryConfigJob];
const RETRY_AFTER_ERROR_S = 600;

interface Row { name: string; next_run: number; state: string | null; last_run: number | null; last_error: string | null }

export function readJob(sql: Sql, name: string) {
  const row = sql.one<Row>("SELECT * FROM jobs WHERE name = ?", name);
  return row && { ...row, state: row.state == null ? null : JSON.parse(row.state) };
}

function save(sql: Sql, name: string, next: number, state: unknown, now: number, error: string | null) {
  sql.run(`INSERT INTO jobs (name, next_run, state, last_run, last_error) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(name) DO UPDATE SET next_run = excluded.next_run, state = excluded.state, last_run = excluded.last_run, last_error = excluded.last_error`,
  name, next, JSON.stringify(state ?? null), now, error);
}

/** Runs every due job in order; returns the names of the jobs it ran. */
export async function runDueJobs(ctx: JobContext, jobs: Job<any>[] = JOBS): Promise<string[]> {
  const ran: string[] = [];
  for (const job of jobs) {
    const row = readJob(ctx.sql, job.name);
    if (row && row.next_run > ctx.now) continue;
    const state = row ? row.state : job.initial;
    ran.push(job.name);
    try {
      const out = await job.run(ctx, state);
      save(ctx.sql, job.name, out.next, out.state, ctx.now, null);
    } catch (error) {
      save(ctx.sql, job.name, ctx.now + RETRY_AFTER_ERROR_S, state, ctx.now, errorText(error));
    }
  }
  return ran;
}

/** Records a hole in the samples between `from` and `to` and makes the gap job due now. */
export function noteGap(sql: Sql, from: number, to: number, now: number): void {
  const job = readJob(sql, gapJob.name);
  const pending = job?.state as PendingGap | undefined;
  const gap: PendingGap = { from: Math.min(pending?.from ?? from, from), to: Math.max(pending?.to ?? to, to), at: 0, until: now + GAP_GIVE_UP_S };
  save(sql, gapJob.name, now, gap, job?.last_run ?? now, null);
}

export const readBatteryHealth = (sql: Sql): BatteryHealth | null => readJob(sql, batteryJob.name)?.state ?? null;

export function readBatteryConfig(sql: Sql): BatteryConfig | null {
  const row = sql.one<{ config: string }>("SELECT config FROM device WHERE config IS NOT NULL ORDER BY config_at DESC LIMIT 1");
  return row && JSON.parse(row.config) as BatteryConfig;
}
