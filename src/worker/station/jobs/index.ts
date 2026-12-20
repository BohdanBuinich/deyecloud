/* Periodic work, run after each collection. Every job keeps its state and next run in
   `jobs`; a job that throws records the error and is tried again in ten minutes, and
   never stops the others. */
import type { Sql } from "../sql";
import { batteryJob, type BatteryAnalysis } from "./battery";
import { batteryConfigJob } from "./batteryConfig";
import { GAP_GIVE_UP_S, gapJob, type PendingGap } from "./gap";
import { monthJob } from "./month";
import { pruneJob } from "./prune";
import { settleJob } from "./settle";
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
      save(ctx.sql, job.name, ctx.now + RETRY_AFTER_ERROR_S, state, ctx.now, (error instanceof Error ? error.message : String(error)).slice(0, 300));
    }
  }
  return ran;
}

/** Records a hole in the samples between `from` and `to` and makes the gap job due now. */
export function noteGap(sql: Sql, from: number, to: number, now: number): void {
  const pending = readJob(sql, "gap")?.state as PendingGap;
  const until = now + GAP_GIVE_UP_S;
  const gap = pending ? { from: Math.min(pending.from, from), to: Math.max(pending.to, to), at: 0, until } : { from, to, at: 0, until };
  save(sql, "gap", now, gap, readJob(sql, "gap")?.last_run ?? now, null);
}

export function readBatteryHealth(sql: Sql): BatteryAnalysis {
  return (readJob(sql, "battery")?.state as { data: BatteryAnalysis } | null)?.data ?? null;
}

export function readBatteryConfig(sql: Sql): { shutdown: number | null; low: number | null } | null {
  const row = sql.one<{ config: string | null }>("SELECT config FROM device WHERE config IS NOT NULL ORDER BY config_at DESC LIMIT 1");
  try { return row?.config ? JSON.parse(row.config) : null; } catch { return null; }
}
