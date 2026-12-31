/* What is wrong with collection right now, from the facts the station keeps.
   - collection: no successful collection for FAILING_AFTER_S; the cause is a Deye login
     hold (with when it ends) or Deye failing to answer;
   - frozen: Deye answers, but the newest reading is older than the stale threshold;
   - stalled: no collection was even tried for STALLED_AFTER_S: the alarm is not running.
     Only a request can see this (the cron watchdog restarts the alarm within 30 minutes).
   A problem is worth telling the operator once it has lasted ALERT_AFTER_S. */
import type { Problem } from "../../../shared/contract";
import { MINUTE_S } from "../../../shared/durations";
import type { Sql } from "../storage/sql";

export const ALERT_AFTER_S = 15 * MINUTE_S;
/** Successes are three to four minutes apart; one failed minute after that is noise, not a problem. */
const FAILING_AFTER_S = 5 * MINUTE_S;
const STALLED_AFTER_S = 5 * MINUTE_S;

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
    out.push(
      held
        ? { kind: "collection", since, cause: "login", detail: f.login.msg, until: f.login.holdUntil! }
        : { kind: "collection", since, cause: "deye", detail: f.lastError },
    );
  }
  if (f.frozenSince != null) out.push({ kind: "frozen", since: f.frozenSince });
  const tried = Math.max(f.lastPollOk ?? 0, f.lastErrorAt ?? 0, f.startedAt);
  if (now - tried > STALLED_AFTER_S) out.push({ kind: "stalled", since: tried });
  return out;
}

/** Reads the facts; `login` comes from the Deye client, which owns its hold. */
export function readFacts(sql: Sql, login: HealthFacts["login"]) {
  const facts = sql.one<Omit<HealthFacts, "login"> & { lastTrendAt: number | null }>(`
    SELECT station.created_at AS startedAt, health.last_poll_ok AS lastPollOk,
      health.last_error AS lastError, health.last_error_at AS lastErrorAt,
      health.frozen_since AS frozenSince, health.last_trend_at AS lastTrendAt
    FROM station CROSS JOIN health
  `)!;
  return { ...facts, login };
}
