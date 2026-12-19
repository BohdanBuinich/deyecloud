import { formatBuildingCharge, formatBuildingTime, getBuildingStatus, type BuildingReading } from "../shared/buildingStatus";
import { deyeAlarmLabel } from "../shared/device";
import type { DeyeAlert } from "../shared/deviceTypes";
import { isFrozenReading, isObservationTimeValid } from "../shared/freeze";
import { STALE_AFTER_S } from "./env";
import { escapeMarkdown, telegramMarkdown, telegramTime } from "./telegramMessages";

const STATE_KEY = "telegram_alert_state";
const BATTERY_REARM_MARGIN = 3;
const DELIVERY_WINDOW_S = 2 * 60 * 60;
// Match the Deye alarm lookback so a temporarily missing active fault won't be resent.
const DELIVERY_RETENTION_S = 180 * 24 * 60 * 60;

interface AlertState {
  battery?: { at: number; low: boolean };
  faults?: { checkedAt: number; baselineAt: number; active: string[] };
}

export interface AlertObservation {
  reading: BuildingReading;
  activeAlarms?: DeyeAlert[];
  pollStartedAt: number;
}

interface AlertMessage {
  id: string;
  text: string;
}

export function telegramAlertRecipients(value?: string): string[] {
  const ids = value?.trim().split(/\s*,\s*/) ?? [];
  // Reject the whole list if a destination is malformed. Private chat IDs are positive.
  return ids.every((id) => /^[1-9]\d*$/.test(id) && Number.isSafeInteger(Number(id))) ? [...new Set(ids)] : [];
}

function evaluateAlerts(previous: AlertState, observation: AlertObservation, lowSoc: number, now: number) {
  const next = { ...previous };
  const alerts: AlertMessage[] = [];
  const { observedAt, charge } = getBuildingStatus(observation.reading, now);
  if (charge != null && observedAt != null && observedAt > (previous.battery?.at ?? 0)
    && !isFrozenReading(observedAt, now, STALE_AFTER_S).frozen) {
    const low = charge < lowSoc || (previous.battery?.low === true && charge < lowSoc + BATTERY_REARM_MARGIN);
    next.battery = { at: observedAt, low };
    if (low && previous.battery?.low === false) {
      const detail = `Заряд акумулятора · ${formatBuildingCharge(charge)}%\nПоріг сповіщення · ${lowSoc}%`;
      alerts.push({
        id: `battery:${observedAt}`,
        text: `*🪫 Низький заряд акумулятора*\n\n${escapeMarkdown(detail)}\n\n_${escapeMarkdown(telegramTime(observedAt))}_`,
      });
    }
  }

  const { activeAlarms, pollStartedAt } = observation;
  if (activeAlarms && pollStartedAt > (previous.faults?.checkedAt ?? 0)) {
    const baselineAt = previous.faults?.baselineAt ?? pollStartedAt;
    const known = new Set(previous.faults?.active);
    const active = new Set<string>();
    for (const alarm of activeAlarms) {
      if (alarm.level < 2 || alarm.end != null || !isObservationTimeValid(alarm.start, now)) continue;
      const id = JSON.stringify([alarm.deviceSn, alarm.alertId, alarm.start]);
      if (previous.faults && alarm.start >= baselineAt && !known.has(id) && !active.has(id)) {
        const name = deyeAlarmLabel(alarm.name, "uk").trim().slice(0, 300) || "Дані Deye";
        const time = `Початок · ${formatBuildingTime(alarm.start)} за Києвом`;
        alerts.push({ id, text: `*🚨 Аварія інвертора*\n\n${escapeMarkdown(name)}\n\n_${escapeMarkdown(time)}_` });
      }
      active.add(id);
    }
    next.faults = { checkedAt: pollStartedAt, baselineAt, active: [...active] };
  }
  return { next, alerts };
}

export async function queueTelegramAlerts(
  db: D1Database, observation: AlertObservation, lowSoc: number, recipients: readonly string[], now: number,
): Promise<void> {
  if (!recipients.length) return;
  for (let attempt = 0; attempt < 3; attempt++) {
    const row = await db.prepare("SELECT v FROM meta WHERE k=?").bind(STATE_KEY).first<{ v: string }>();
    const stored = row?.v ?? null;
    const { next, alerts } = evaluateAlerts(stored ? JSON.parse(stored) as AlertState : {}, observation, lowSoc, now);
    const updated = JSON.stringify(next);
    if (updated === (stored ?? "{}")) return;

    // Both writes compare the same prior state inside one transaction. A concurrent
    // poll that wins the race forces this poll to evaluate again against its state.
    const enqueue = db.prepare(`INSERT INTO telegram_alert_delivery (event_id, chat_id, message, created_at, next_attempt)
      SELECT json_extract(alerts.value, '$.id'), recipients.value, json_extract(alerts.value, '$.text'), ?, ?
      FROM json_each(?) AS alerts CROSS JOIN json_each(?) AS recipients
      WHERE (SELECT v FROM meta WHERE k=?) IS ?
      ON CONFLICT(event_id, chat_id) DO NOTHING`)
      .bind(now, now, JSON.stringify(alerts), JSON.stringify(recipients), STATE_KEY, stored);
    const update = db.prepare(`INSERT INTO meta (k,v) SELECT ?,? WHERE (SELECT v FROM meta WHERE k=?) IS ?
      ON CONFLICT(k) DO UPDATE SET v=excluded.v`).bind(STATE_KEY, updated, STATE_KEY, stored);
    const result = alerts.length ? (await db.batch([enqueue, update]))[1] : await update.run();
    if (result.meta.changes === 1) return;
  }
  throw new Error("Telegram alert state changed concurrently");
}

interface Delivery {
  event_id: string;
  chat_id: string;
  message: string;
  attempts: number;
}

export async function deliverTelegramAlerts(db: D1Database, token: string, recipients: readonly string[], now: number): Promise<void> {
  if (!recipients.length) return;

  // Claim before sending, allowing another cron run to retry an expired claim.
  // Pending messages for IDs removed from the allowlist are never selected.
  const { results } = await db.prepare(`UPDATE telegram_alert_delivery
    SET next_attempt=?, attempts=attempts+1
    WHERE rowid IN (
      SELECT rowid FROM telegram_alert_delivery
      WHERE finished_at IS NULL AND next_attempt<=? AND created_at>?
        AND chat_id IN (SELECT value FROM json_each(?))
      ORDER BY next_attempt, rowid LIMIT 20
    )
    RETURNING event_id, chat_id, message, attempts`)
    .bind(now + 120, now, now - DELIVERY_WINDOW_S, JSON.stringify(recipients)).all<Delivery>();

  const sends = results.length ? await send(db, token, results, now) : [];
  await db.prepare("DELETE FROM telegram_alert_delivery WHERE created_at<=?").bind(now - DELIVERY_RETENTION_S).run();
  if (sends.some((send) => send.status === "rejected")) throw new Error("Telegram delivery state could not be recorded");
}

// The Telegram client is loaded only when a run has something to send.
async function send(db: D1Database, token: string, deliveries: Delivery[], now: number) {
  const { Api, GrammyError } = await import("grammy/web");
  const api = new Api(token, { timeoutSeconds: 8 });
  return Promise.allSettled(deliveries.map(async (delivery) => {
    let finishedAt: number | null = now;
    let nextAttempt = now;
    try {
      await api.sendMessage(delivery.chat_id, delivery.message, telegramMarkdown);
    } catch (error) {
      const code = error instanceof GrammyError ? error.error_code : null;
      if (code === 400 || code === 403) {
        console.warn("Telegram rejected an alert delivery", code);
      } else {
        const delay = Math.min(1800, 60 * 2 ** Math.min(delivery.attempts - 1, 5));
        const retryAfter = error instanceof GrammyError ? error.parameters.retry_after ?? 0 : 0;
        finishedAt = null;
        nextAttempt = now + Math.max(delay, retryAfter);
        console.warn("Telegram alert delivery will retry", code ?? "network");
      }
    }
    await db.prepare(`UPDATE telegram_alert_delivery SET finished_at=?, next_attempt=?
      WHERE event_id=? AND chat_id=? AND attempts=?`)
      .bind(finishedAt, nextAttempt, delivery.event_id, delivery.chat_id, delivery.attempts).run();
  }));
}
