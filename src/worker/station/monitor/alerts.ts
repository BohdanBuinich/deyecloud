/* Telegram alerts to the operators named in TELEGRAM_ALERT_USER_IDS. With nobody named,
   nothing is evaluated, stored or sent.

   - Battery: a fresh measured charge going from not-low to low; low clears only 3 % above
     the threshold. The first observation is a silent baseline.
   - Faults: inverter alarms of fault level that started after the first check. A missing
     alarm list (Deye did not answer) changes nothing.
   - Collection: a problem (see problems.ts) that has lasted ALERT_AFTER_S, and its end.

   Each alert is queued once per recipient in `alert_outbox` and sent by `deliver`, which
   retries with backoff and gives up two hours after the alert was queued. `alert_state`
   is written only when something changed. */
import { getBuildingStatus } from "../../../shared/buildingStatus";
import type { Reading } from "../../../shared/contract";
import { deyeAlarmLabel } from "../../../shared/device";
import type { DeyeAlert } from "../../../shared/deviceTypes";
import { freshness, isObservationTime } from "../../../shared/freshness";
import { TelegramError, type TelegramCall } from "../../telegram/api";
import { collectionAlert, faultAlert, frozenAlert, lowBatteryAlert, markdown, recoveredAlert } from "../../telegram/messages";
import type { Sql } from "../sql";
import { ALERT_AFTER_S, type Problem, type ProblemKind } from "./problems";

const REARM_MARGIN = 3;
const DELIVERY_WINDOW_S = 2 * 3600;
const RETENTION_S = 180 * 86_400;
const BATCH = 20;

export interface Alert { id: string; text: string }

export interface Observed {
  /** The stored reading after this collection, or null when collection failed. */
  reading: Reading | null;
  activeAlarms?: DeyeAlert[];
  pollStartedAt: number;
  problems: Problem[];
  lowSoc: number;
}

interface Faults { checkedAt: number; baselineAt: number; active: string[] }
type Alerted = Exclude<ProblemKind, "stalled">;
type Ops = Partial<Record<Alerted, { since: number; alerted: boolean }>>;
interface State { battery_low: number | null; faults: string | null; ops: string | null }

/** Private chat IDs from a comma-separated list; a single malformed entry rejects the list. */
export function recipients(value?: string): string[] {
  const ids = value?.trim().split(/\s*,\s*/) ?? [];
  return ids.every((id) => /^[1-9]\d*$/.test(id) && Number.isSafeInteger(Number(id))) ? [...new Set(ids)] : [];
}

function battery(state: State, reading: Reading | null, lowSoc: number, now: number): { alerts: Alert[]; low?: 0 | 1 } {
  const { observedAt, charge } = getBuildingStatus(reading, now);
  if (charge == null || observedAt == null || freshness(observedAt, now) !== "current") return { alerts: [] };
  const wasLow = state.battery_low == null ? null : state.battery_low === 1;
  const low = charge < lowSoc || (wasLow === true && charge < lowSoc + REARM_MARGIN);
  const alerts = low && wasLow === false ? [{ id: `battery:${observedAt}`, text: lowBatteryAlert(charge, lowSoc, observedAt) }] : [];
  return { alerts, low: wasLow === low ? undefined : low ? 1 : 0 };
}

function faults(state: State, active: DeyeAlert[] | undefined, at: number, now: number): { alerts: Alert[]; next?: Faults } {
  const previous = state.faults ? JSON.parse(state.faults) as Faults : null;
  if (!active || at <= (previous?.checkedAt ?? 0)) return { alerts: [] };
  const baselineAt = previous?.baselineAt ?? at;
  const known = new Set(previous?.active);
  const seen = new Set<string>();
  const alerts: Alert[] = [];
  for (const alarm of active) {
    if (alarm.level < 2 || alarm.end != null || !isObservationTime(alarm.start, now)) continue;
    const id = JSON.stringify([alarm.deviceSn, alarm.alertId, alarm.start]);
    if (previous && alarm.start >= baselineAt && !known.has(id) && !seen.has(id)) {
      alerts.push({ id, text: faultAlert(deyeAlarmLabel(alarm.name, "uk").trim().slice(0, 300) || "Дані Deye", alarm.start) });
    }
    seen.add(id);
  }
  const unchanged = previous && previous.active.length === seen.size && previous.active.every((id) => seen.has(id));
  // The check time only matters for ordering; an unchanged list needs no write.
  return { alerts, next: unchanged ? undefined : { checkedAt: at, baselineAt, active: [...seen] } };
}

function operations(state: State, current: Problem[], now: number): { alerts: Alert[]; next?: Ops } {
  const before: Ops = state.ops ? JSON.parse(state.ops) as Ops : {};
  const next: Ops = {};
  const alerts: Alert[] = [];
  for (const p of current) {
    if (p.kind === "stalled") continue; // a running tick is never stalled
    const kept = before[p.kind]?.since === p.since ? { ...before[p.kind]! } : { since: p.since, alerted: false };
    if (!kept.alerted && now - p.since >= ALERT_AFTER_S) {
      alerts.push({
        id: `ops:${p.kind}:${p.since}`,
        text: p.kind === "frozen" ? frozenAlert(p.since) : collectionAlert(p.cause, p.since, p.detail, p.cause === "login" ? p.until : undefined),
      });
      kept.alerted = true;
    }
    next[p.kind] = kept;
  }
  for (const [kind, was] of Object.entries(before) as [Alerted, { since: number; alerted: boolean }][]) {
    if (was.alerted && next[kind]?.since !== was.since) alerts.push({ id: `ops:${kind}:${was.since}:ok`, text: recoveredAlert(kind, was.since, now) });
  }
  return { alerts, next: JSON.stringify(next) === JSON.stringify(before) ? undefined : next };
}

/** Evaluates one tick and queues new alerts for `to`. Returns how many messages it queued. */
export function queueAlerts(sql: Sql, o: Observed, to: readonly string[], now: number): number {
  if (!to.length) return 0;
  const state = sql.one<State>("SELECT battery_low, faults, ops FROM alert_state")!;
  const b = battery(state, o.reading, o.lowSoc, now);
  const f = o.reading ? faults(state, o.activeAlarms, o.pollStartedAt, now) : { alerts: [] };
  const ops = operations(state, o.problems, now);
  if (b.low !== undefined) sql.run("UPDATE alert_state SET battery_low = ?", b.low);
  if (f.next) sql.run("UPDATE alert_state SET faults = ?", JSON.stringify(f.next));
  if (ops.next) sql.run("UPDATE alert_state SET ops = ?", JSON.stringify(ops.next));
  let queued = 0;
  for (const a of [...b.alerts, ...f.alerts, ...ops.alerts]) for (const chat of to) {
    queued += sql.run(`INSERT INTO alert_outbox (event_id, chat_id, text, created_at, next_attempt) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT DO NOTHING`, a.id, chat, a.text, now, now);
  }
  return queued;
}

/** Sends due messages to current recipients. 400/403 end a delivery; other failures retry
 *  after 1, 2, 4 … 30 minutes, or Telegram's retry_after when longer. */
export async function deliverAlerts(sql: Sql, call: TelegramCall, to: readonly string[], now: number): Promise<void> {
  if (!to.length) return;
  const due = sql.all<{ event_id: string; chat_id: string; text: string; attempts: number }>(
    `SELECT event_id, chat_id, text, attempts FROM alert_outbox
     WHERE finished_at IS NULL AND next_attempt <= ? AND created_at > ? AND chat_id IN (SELECT value FROM json_each(?))
     ORDER BY next_attempt LIMIT ?`, now, now - DELIVERY_WINDOW_S, JSON.stringify(to), BATCH);
  for (const d of due) {
    const attempts = d.attempts + 1;
    let finished: number | null = now, next = now;
    try {
      await call("sendMessage", { chat_id: d.chat_id, text: d.text, ...markdown });
    } catch (error) {
      const code = error instanceof TelegramError ? error.code : null;
      if (code === 400 || code === 403) console.warn("Telegram refused an alert", code);
      else {
        finished = null;
        next = now + Math.max(Math.min(1800, 60 * 2 ** Math.min(attempts - 1, 5)), error instanceof TelegramError ? error.retryAfter : 0);
        console.warn("Telegram alert will be retried", code ?? "network");
      }
    }
    sql.run("UPDATE alert_outbox SET attempts = ?, finished_at = ?, next_attempt = ? WHERE event_id = ? AND chat_id = ?",
      attempts, finished, next, d.event_id, d.chat_id);
  }
}

/** Forgets deliveries older than the retention; run by the daily prune. */
export const pruneAlerts = (sql: Sql, now: number) => sql.run("DELETE FROM alert_outbox WHERE created_at <= ?", now - RETENTION_S);
