/* What the operators are alerted to: those named in TELEGRAM_ALERT_USER_IDS. With nobody named,
   nothing is evaluated, stored or sent.

   - Battery: a fresh measured charge going from not-low to low; low clears only 3 % above
     the threshold. The first observation is a silent baseline.
   - Faults: inverter alarms of fault level that started after the first check. A missing
     alarm list (Deye did not answer) changes nothing.
   - Collection: a problem (see problems.ts) that has lasted ALERT_AFTER_S, and its end.

   `alert_state` is written only when something changed; outbox.ts sends what is queued. */
import { getBuildingStatus } from "../../../shared/buildingStatus";
import { isFault, type DeyeAlert, type Problem, type ProblemKind, type Reading } from "../../../shared/contract";
import { isObservationTime } from "../../../shared/freshness";
import { deyeAlarmLabel } from "../../../shared/locales/alarms";
import { collectionAlert, faultAlert, frozenAlert, lowBatteryAlert, recoveredAlert } from "../../telegram/messages";
import type { Sql } from "../storage/sql";
import { enqueue, type Alert } from "./outbox";
import { ALERT_AFTER_S } from "./problems";

const REARM_MARGIN = 3;

interface Observed {
  /** The stored reading after this collection, or null when collection failed. */
  reading: Reading | null;
  activeAlarms?: DeyeAlert[];
  pollStartedAt: number;
  problems: Problem[];
  lowSoc: number;
}

interface Faults {
  checkedAt: number;
  baselineAt: number;
  active: string[];
}
type Alerted = Exclude<ProblemKind, "stalled">;
type Ops = Partial<Record<Alerted, { since: number; alerted: boolean }>>;
interface State {
  battery_low: number | null;
  faults: string | null;
  ops: string | null;
}

function battery(state: State, reading: Reading | null, lowSoc: number, now: number): { alerts: Alert[]; low?: 0 | 1 } {
  const { freshness, observedAt, charge } = getBuildingStatus(reading, now);
  if (freshness !== "current" || observedAt == null || charge == null) return { alerts: [] };
  const wasLow = state.battery_low == null ? null : state.battery_low === 1;
  const low = charge < lowSoc || (wasLow === true && charge < lowSoc + REARM_MARGIN);
  const alerts =
    low && wasLow === false ? [{ id: `battery:${observedAt}`, text: lowBatteryAlert(charge, lowSoc, observedAt) }] : [];
  return { alerts, low: wasLow === low ? undefined : low ? 1 : 0 };
}

function faults(
  state: State,
  active: DeyeAlert[] | undefined,
  at: number,
  now: number,
): { alerts: Alert[]; next?: Faults } {
  const previous = state.faults ? (JSON.parse(state.faults) as Faults) : null;
  if (!active || at <= (previous?.checkedAt ?? 0)) return { alerts: [] };
  const baselineAt = previous?.baselineAt ?? at;
  const known = new Set(previous?.active);
  const seen = new Set<string>();
  const alerts: Alert[] = [];
  for (const alarm of active) {
    if (!isFault(alarm) || alarm.end != null || !isObservationTime(alarm.start, now)) continue;
    const id = JSON.stringify([alarm.deviceSn, alarm.alertId, alarm.start]);
    if (previous && alarm.start >= baselineAt && !known.has(id) && !seen.has(id)) {
      alerts.push({ id, text: faultAlert(deyeAlarmLabel(alarm.name, "uk").trim().slice(0, 300), alarm.start) });
    }
    seen.add(id);
  }
  const unchanged = previous && previous.active.length === seen.size && previous.active.every((id) => seen.has(id));
  // The check time only matters for ordering; an unchanged list needs no write.
  return { alerts, next: unchanged ? undefined : { checkedAt: at, baselineAt, active: [...seen] } };
}

function operations(state: State, current: Problem[], now: number): { alerts: Alert[]; next?: Ops } {
  const before: Ops = state.ops ? (JSON.parse(state.ops) as Ops) : {};
  const next: Ops = {};
  const alerts: Alert[] = [];
  for (const p of current) {
    if (p.kind === "stalled") continue; // a collection that runs is not stalled
    const kept = before[p.kind]?.since === p.since ? { ...before[p.kind]! } : { since: p.since, alerted: false };
    if (!kept.alerted && now - p.since >= ALERT_AFTER_S) {
      alerts.push({
        id: `ops:${p.kind}:${p.since}`,
        text:
          p.kind === "frozen"
            ? frozenAlert(p.since)
            : collectionAlert(p.cause, p.since, p.detail, p.cause === "login" ? p.until : undefined),
      });
      kept.alerted = true;
    }
    next[p.kind] = kept;
  }
  for (const [kind, was] of Object.entries(before) as [Alerted, { since: number; alerted: boolean }][]) {
    if (was.alerted && next[kind]?.since !== was.since)
      alerts.push({ id: `ops:${kind}:${was.since}:ok`, text: recoveredAlert(kind, was.since, now) });
  }
  return { alerts, next: JSON.stringify(next) === JSON.stringify(before) ? undefined : next };
}

/** Judges one collection and queues new alerts for `to`; returns how many messages it queued. */
export function queueAlerts(sql: Sql, o: Observed, to: readonly string[], now: number): number {
  if (!to.length) return 0;
  const state = sql.one<State>("SELECT battery_low, faults, ops FROM alert_state")!;
  const b = battery(state, o.reading, o.lowSoc, now);
  const f = o.reading ? faults(state, o.activeAlarms, o.pollStartedAt, now) : { alerts: [] };
  const ops = operations(state, o.problems, now);
  if (b.low !== undefined) sql.run("UPDATE alert_state SET battery_low = ?", b.low);
  if (f.next) sql.run("UPDATE alert_state SET faults = ?", JSON.stringify(f.next));
  if (ops.next) sql.run("UPDATE alert_state SET ops = ?", JSON.stringify(ops.next));
  return enqueue(sql, [...b.alerts, ...f.alerts, ...ops.alerts], to, now);
}
