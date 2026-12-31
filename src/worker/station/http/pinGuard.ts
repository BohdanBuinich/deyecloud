/* Wrong PINs, one row each, by client: a keyed hash of the address (see clientKey).

   Three wrong PINs are free; then each attempt waits 5 s, doubling to 15 minutes. A wrong
   PIN counts for an hour, or until the client enters the right one. Against many addresses
   guessing together, GLOBAL_FAILS wrong PINs within 15 minutes hold every client until the
   oldest of them is 15 minutes old. */
import { HOUR_S, MINUTE_S } from "../../../shared/durations";
import { backoff } from "../../backoff";
import type { Sql } from "../storage/sql";

const FREE_FAILS = 3;
const HOLD_BASE_S = 5,
  HOLD_MAX_S = 15 * MINUTE_S;
export const FORGET_AFTER_S = HOUR_S;
export const GLOBAL_FAILS = 100;
const GLOBAL_WINDOW_S = 15 * MINUTE_S;

export const holdFor = (fails: number) =>
  fails <= FREE_FAILS ? 0 : backoff(fails - FREE_FAILS, HOLD_BASE_S, HOLD_MAX_S);

function clientHold(sql: Sql, client: string, now: number): number {
  const { fails, last } = sql.one<{ fails: number; last: number | null }>(
    "SELECT COUNT(*) AS fails, MAX(at) AS last FROM pin_failures WHERE client = ? AND at > ?",
    client,
    now - FORGET_AFTER_S,
  )!;
  return last == null ? 0 : last + holdFor(fails) - now;
}

function globalHold(sql: Sql, now: number): number {
  const oldest = sql.one<{ at: number }>(
    "SELECT at FROM pin_failures WHERE at > ? ORDER BY at DESC LIMIT 1 OFFSET ?",
    now - GLOBAL_WINDOW_S,
    GLOBAL_FAILS - 1,
  );
  return oldest ? oldest.at + GLOBAL_WINDOW_S - now : 0;
}

/** Seconds this client must still wait before it may try a PIN; 0 when it may try now. */
export const waitFor = (sql: Sql, client: string, now: number): number =>
  Math.max(0, clientHold(sql, client, now), globalHold(sql, now));

/** Books a wrong PIN; returns how long the client waits before the next attempt. */
export function recordFailure(sql: Sql, client: string, now: number): number {
  sql.run("DELETE FROM pin_failures WHERE at <= ?", now - FORGET_AFTER_S);
  sql.run("INSERT INTO pin_failures (client, at) VALUES (?, ?)", client, now);
  return waitFor(sql, client, now);
}

export function clearFailures(sql: Sql, client: string): void {
  sql.run("DELETE FROM pin_failures WHERE client = ?", client);
}
