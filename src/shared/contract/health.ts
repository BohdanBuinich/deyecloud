/* Collection problems, as `GET /api/_health` and the public ping (`GET /api/ping`) report them. */

/** Something wrong with collection now; `since` is when it started. */
export type Problem =
  /** No successful collection: Deye failed to answer. */
  | { kind: "collection"; since: number; cause: "deye"; detail: string | null }
  /** No successful collection: Deye logins are on hold until `until`. */
  | { kind: "collection"; since: number; cause: "login"; detail: string | null; until: number }
  /** Deye answers, but the newest reading is stale. */
  | { kind: "frozen"; since: number }
  /** No collection was even tried: the alarm is not running. */
  | { kind: "stalled"; since: number };

export type ProblemKind = Problem["kind"];

export interface Ping {
  ok: boolean;
  problems: ProblemKind[];
}
