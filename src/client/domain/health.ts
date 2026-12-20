/* The operator's "Data collection" card: one line per problem, or that all is well. */
import type { Health, Problem } from "../../shared/contract";

export type HealthLine =
  | { key: "health.deye"; since: number; detail: string | null }
  | { key: "health.login"; since: number; detail: string | null; until: number }
  | { key: "health.frozen"; since: number }
  | { key: "health.stalled"; since: number };

const line = (p: Problem): HealthLine =>
  p.kind === "collection"
    ? p.cause === "login" ? { key: "health.login", since: p.since, detail: p.detail, until: p.until } : { key: "health.deye", since: p.since, detail: p.detail }
    : { key: `health.${p.kind}`, since: p.since };

export interface HealthView {
  ok: boolean;
  lines: HealthLine[];
  lastPollOk: number | null;
  /** Telegram alerts reach somebody. */
  alerting: boolean;
  recipients: number;
  cutoff: Health["battery"];
}

export function healthView(h: Health): HealthView {
  return { ok: h.ok, lines: h.problems.map(line), lastPollOk: h.lastPollOk, alerting: h.alerts.bot && h.alerts.recipients > 0, recipients: h.alerts.recipients, cutoff: h.battery };
}
