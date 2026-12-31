/* Alerts on their way to Telegram. Each is queued once per recipient in `alert_outbox`;
   delivery retries with backoff and gives up two hours after the alert was queued. */
import { DAY_S, HOUR_S, MINUTE_S } from "../../../shared/durations";
import { backoff } from "../../backoff";
import { TelegramError, type TelegramCall } from "../../telegram/api";
import { markdown } from "../../telegram/messages";
import type { Sql } from "../storage/sql";

const DELIVERY_WINDOW_S = 2 * HOUR_S;
const RETENTION_S = 180 * DAY_S;
const BATCH = 20;
const RETRY_BASE_S = MINUTE_S,
  RETRY_MAX_S = 30 * MINUTE_S;

/** `id` names the occasion, so an alert evaluated twice is sent once. */
export interface Alert {
  id: string;
  text: string;
}

/** Private chat IDs from a comma-separated list; a single malformed entry rejects the list. */
export function recipients(value?: string): string[] {
  const ids = value?.trim().split(/\s*,\s*/) ?? [];
  return ids.every((id) => /^[1-9]\d*$/.test(id) && Number.isSafeInteger(Number(id))) ? [...new Set(ids)] : [];
}

/** Queues alerts for every recipient; returns how many messages are new. */
export function enqueue(sql: Sql, alerts: readonly Alert[], to: readonly string[], now: number): number {
  let queued = 0;
  for (const { id, text } of alerts)
    for (const chat of to) {
      queued += sql.run(
        `INSERT INTO alert_outbox (event_id, chat_id, text, created_at, next_attempt) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT DO NOTHING`,
        id,
        chat,
        text,
        now,
        now,
      );
    }
  return queued;
}

/** Seconds to wait before the next attempt, or null when Telegram refused for good. */
function retryIn(error: unknown, attempts: number): number | null {
  const refused = error instanceof TelegramError ? error : null;
  if (refused?.code === 400 || refused?.code === 403) return null;
  return Math.max(backoff(attempts, RETRY_BASE_S, RETRY_MAX_S), refused?.retryAfter ?? 0);
}

/** Sends due messages to current recipients. */
export async function deliverAlerts(sql: Sql, call: TelegramCall, to: readonly string[], now: number): Promise<void> {
  if (!to.length) return;
  const due = sql.all<{ event_id: string; chat_id: string; text: string; attempts: number }>(
    `SELECT event_id, chat_id, text, attempts FROM alert_outbox
     WHERE finished_at IS NULL AND next_attempt <= ? AND created_at > ? AND chat_id IN (SELECT value FROM json_each(?))
     ORDER BY next_attempt LIMIT ?`,
    now,
    now - DELIVERY_WINDOW_S,
    JSON.stringify(to),
    BATCH,
  );
  for (const { event_id, chat_id, text, attempts: before } of due) {
    const attempts = before + 1;
    let wait: number | null = null;
    try {
      await call("sendMessage", { chat_id, text, ...markdown });
    } catch (error) {
      wait = retryIn(error, attempts);
      console.warn(
        wait == null ? "Telegram refused an alert" : "Telegram alert will be retried",
        error instanceof TelegramError ? error.code : "network",
      );
    }
    sql.run(
      "UPDATE alert_outbox SET attempts = ?, finished_at = ?, next_attempt = ? WHERE event_id = ? AND chat_id = ?",
      attempts,
      wait == null ? now : null,
      now + (wait ?? 0),
      event_id,
      chat_id,
    );
  }
}

/** Forgets deliveries older than the retention; run by the daily prune. */
export const pruneAlerts = (sql: Sql, now: number) =>
  sql.run("DELETE FROM alert_outbox WHERE created_at <= ?", now - RETENTION_S);
