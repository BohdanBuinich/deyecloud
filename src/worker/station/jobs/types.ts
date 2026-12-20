import type { Deye } from "../../deye/client";
import type { Sql } from "../sql";

/** What a history import did: the days that received samples or totals. */
export interface ImportResult { days: string[]; totalsDays: string[]; samplesWritten: number }

export interface JobContext {
  sql: Sql;
  deye: Deye;
  now: number;
  zone: string;
  /** The primary inverter's serial, when known. */
  sn: string | null;
  history: HistoryOps;
}

/** History calls a job may make, bound to this station. */
export interface HistoryOps {
  importDays: (from: string, to: string) => Promise<ImportResult>;
  refreshMonth: (ym: string) => Promise<{ wrote: number; gaps: number }>;
}

/** Periodic work. `run` returns the job's new state and when it should run next. */
export interface Job<S> {
  name: string;
  initial: S;
  run(ctx: JobContext, state: S): Promise<{ state: S; next: number }>;
}
