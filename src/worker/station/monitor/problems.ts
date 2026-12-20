/* What is wrong with collection right now, from the facts the station keeps.
   - collection: no successful collection for over two minutes; the cause is a Deye login
     hold (with when it ends) or Deye failing to answer;
   - frozen: Deye answers, but the newest reading is older than the stale threshold;
   - stalled: no collection was even tried for STALLED_AFTER_S: the alarm is not running.
     Only a request can see this (the cron watchdog restarts the alarm within 30 minutes).
   A problem is worth telling the operator once it has lasted ALERT_AFTER_S. */
import type { Problem } from "../../../shared/contract";
import type { Sql } from "../sql";

export type { Problem, ProblemKind } from "../../../shared/contract";

export const ALERT_AFTER_S = 15 * 60;
/** One failed minute between successes is noise, not a problem. */
const FAILING_AFTER_S = 120;
export const STALLED_AFTER_S = 5 * 60;

export interface HealthFacts {
  /** When this station's storage was created; "since" for a station that never collected. */
  startedAt: number;
  lastPollOk: number | null;
  lastError: string | null;
  lastErrorAt: number | null;
  frozenSince: number | null;
  login: { holdUntil: number | null; msg: string | null };
}


export function problems(f: HealthFacts, now: number): Problem[] {
  const out: Problem[] = [];
  const since = f.lastPollOk ?? f.startedAt;
  if (f.lastError != null && now - since > FAILING_AFTER_S) {
    const held = f.login.holdUntil != null && f.login.holdUntil > now;
    out.push(held
      ? { kind: "collection", since, cause: "login", detail: f.login.msg, until: f.login.holdUntil! }
      : { kind: "collection", since, cause: "deye", detail: f.lastError });
  }
  if (f.frozenSince != null) out.push({ kind: "frozen", since: f.frozenSince });
  const tried = Math.max(f.lastPollOk ?? 0, f.lastErrorAt ?? 0, f.startedAt);
  if (now - tried > STALLED_AFTER_S) out.push({ kind: "stalled", since: tried });
  return out;
}

/** Reads the facts; `login` comes from the Deye client, which owns its hold. */
export function readFacts(sql: Sql, login: HealthFacts["login"]): HealthFacts {
  const h = sql.one<{ last_poll_ok: number | null; last_error: string | null; last_error_at: number | null; frozen_since: number | null }>(
    "SELECT last_poll_ok, last_error, last_error_at, frozen_since FROM health")!;
  const startedAt = sql.one<{ created_at: number }>("SELECT created_at FROM station")!.created_at;
  return { startedAt, lastPollOk: h.last_poll_ok, lastError: h.last_error, lastErrorAt: h.last_error_at, frozenSince: h.frozen_since, login };
}
