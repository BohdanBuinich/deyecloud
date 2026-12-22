import type { Deye } from "../../deye/client";
import type { Sql } from "../storage/sql";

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
  /** Refills days from Deye's history; `totalsDays` are those Deye had totals for. */
  refillDays(from: string, to: string): Promise<{ totalsDays: string[] }>;
  /** Stores Deye's certified figures of a month; `gaps` are the days it has none for. */
  refreshMonth(month: string): Promise<{ gaps: string[] }>;
}

/** Periodic work. `run` returns the job's new state and when it should run next. */
export interface Job<S> {
  name: string;
  initial: S;
  run(ctx: JobContext, state: S): Promise<{ state: S; next: number }>;
}
