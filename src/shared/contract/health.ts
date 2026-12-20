/* The operator's health answer (`GET /api/_health`) and the public ping (`GET /api/ping`). */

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

export interface Health {
  ok: boolean;
  serverTime: number;
  build: string;
  protocol: number;
  problems: Problem[];
  lastPollOk: number | null;
  lastError: { at: number | null; msg: string } | null;
  /** The forecast's cutoff, who set it, and Deye's own value or why it gave none. */
  battery: { cutoffSoc: number; cutoffFrom: "deye" | "operator" | "default"; deyeShutdown: number | null; deyeRefused: string | null };
  /** Telegram alerts: how many recipients are configured, and whether the bot is. */
  alerts: { recipients: number; bot: boolean };
}

export interface Ping { ok: boolean; problems: ProblemKind[] }
