/* Scheduled Telegram alerts: a battery that falls below the low-charge setting, and a
   new inverter fault. Each event is queued once per recipient in `alert_outbox` and sent
   by `deliverAlerts`, which retries with backoff and gives up after two hours.

   Battery: the first observation is a silent baseline; a warning needs a fresh measured
   charge going from not-low to low, and low clears only 3 % above the threshold.
   Faults: alarms of fault level that started after the first check are new; an alarm
   list that is missing (Deye did not answer) changes nothing. */
import { getBuildingStatus, type BuildingReading } from "../../shared/buildingStatus";
import { deyeAlarmLabel } from "../../shared/device";
import type { DeyeAlert } from "../../shared/deviceTypes";
import { isFrozenReading, isObservationTimeValid } from "../../shared/freeze";
import { TelegramError, type TelegramCall } from "../telegram/api";
import { faultAlert, lowBatteryAlert, markdown } from "../telegram/messages";
import { STALE_AFTER_S } from "./constants";
import type { Sql } from "./sql";

const REARM_MARGIN = 3;
const DELIVERY_WINDOW_S = 2 * 3600;
const RETENTION_S = 180 * 86_400;
const BATCH = 20;

export interface AlertObservation { reading: BuildingReading; activeAlarms?: DeyeAlert[]; pollStartedAt: number }
interface Faults { checkedAt: number; baselineAt: number; active: string[] }

/** Private chat IDs from a comma-separated list; a single malformed entry rejects the list. */
export function recipients(value?: string): string[] {
  const ids = value?.trim().split(/\s*,\s*/) ?? [];
  return ids.every((id) => /^[1-9]\d*$/.test(id) && Number.isSafeInteger(Number(id))) ? [...new Set(ids)] : [];
}

/** Evaluates one observation and queues new alerts. Returns how many messages it queued. */
export function queueAlerts(sql: Sql, o: AlertObservation, lowSoc: number, to: readonly string[], now: number): number {
  if (!to.length) return 0;
  const state = sql.one<{ battery_at: number | null; battery_low: number | null; faults: string | null }>("SELECT * FROM alert_state")!;
  const alerts: { id: string; text: string }[] = [];

  const { observedAt, charge } = getBuildingStatus(o.reading, now);
  if (charge != null && observedAt != null && observedAt > (state.battery_at ?? 0) && !isFrozenReading(observedAt, now, STALE_AFTER_S).frozen) {
    const wasLow = state.battery_low == null ? null : state.battery_low === 1;
    const low = charge < lowSoc || (wasLow === true && charge < lowSoc + REARM_MARGIN);
    if (low && wasLow === false) alerts.push({ id: `battery:${observedAt}`, text: lowBatteryAlert(charge, lowSoc, observedAt) });
    sql.run("UPDATE alert_state SET battery_at = ?, battery_low = ?", observedAt, low ? 1 : 0);
  }

  const previous = state.faults ? JSON.parse(state.faults) as Faults : null;
  if (o.activeAlarms && o.pollStartedAt > (previous?.checkedAt ?? 0)) {
    const baselineAt = previous?.baselineAt ?? o.pollStartedAt;
    const known = new Set(previous?.active);
    const active = new Set<string>();
    for (const alarm of o.activeAlarms) {
      if (alarm.level < 2 || alarm.end != null || !isObservationTimeValid(alarm.start, now)) continue;
      const id = JSON.stringify([alarm.deviceSn, alarm.alertId, alarm.start]);
      if (previous && alarm.start >= baselineAt && !known.has(id) && !active.has(id)) {
        alerts.push({ id, text: faultAlert(deyeAlarmLabel(alarm.name, "uk").trim().slice(0, 300) || "Дані Deye", alarm.start) });
      }
      active.add(id);
    }
    sql.run("UPDATE alert_state SET faults = ?", JSON.stringify({ checkedAt: o.pollStartedAt, baselineAt, active: [...active] } satisfies Faults));
  }

  let queued = 0;
  for (const a of alerts) for (const chat of to) {
    queued += sql.run(`INSERT INTO alert_outbox (event_id, chat_id, text, created_at, next_attempt) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT DO NOTHING`, a.id, chat, a.text, now, now);
  }
  return queued;
}

/** Sends due messages to current recipients. 400/403 end a delivery; other failures retry
 *  after 1, 2, 4 … 30 minutes, or Telegram's retry_after when longer. */
export async function deliverAlerts(sql: Sql, call: TelegramCall, to: readonly string[], now: number): Promise<void> {
  if (to.length) {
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
  sql.run("DELETE FROM alert_outbox WHERE created_at <= ?", now - RETENTION_S);
}
