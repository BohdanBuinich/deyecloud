/* Periodic work, run after each collection. Every job keeps its state and next run in
   `jobs`; a job that throws records the error and is tried again in ten minutes, and
   never stops the others. */
import { MINUTE_S } from "../../../shared/durations";
import { errorText } from "../../errorText";
import { batteryJob } from "./battery";
import { cutoffJob } from "./cutoff";
import { gapJob } from "./gap";
import { monthJob } from "./month";
import { pruneJob } from "./prune";
import { settleJob } from "./settle";
import { readJob, saveJob } from "./store";
import type { Job, JobContext } from "./types";

export const JOBS: readonly Job<unknown>[] = [pruneJob, gapJob, settleJob, monthJob, batteryJob, cutoffJob];
const RETRY_AFTER_ERROR_S = 10 * MINUTE_S;

/** Runs every due job in order; returns the names of the jobs it ran. */
export async function runDueJobs(ctx: JobContext, jobs = JOBS): Promise<string[]> {
  const { sql, now } = ctx;
  const ran: string[] = [];
  for (const job of jobs) {
    const saved = readJob<unknown>(sql, job.name);
    if (saved && saved.next_run > now) continue;
    const before = saved ? saved.state : job.initial;
    ran.push(job.name);
    try {
      const { state, next } = await job.run(ctx, before);
      saveJob(sql, job.name, { next_run: next, state, last_run: now, last_error: null });
    } catch (error) {
      saveJob(sql, job.name, {
        next_run: now + RETRY_AFTER_ERROR_S,
        state: before,
        last_run: now,
        last_error: errorText(error),
      });
    }
  }
  return ran;
}
