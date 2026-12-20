/* Wrong PINs, counted per client (by a keyed hash of its address, see clientKey).

   Three wrong PINs are free; then each attempt waits 5 s, doubling to 15 minutes. A
   client's count is forgotten an hour after its last wrong PIN, so one stranger cannot
   keep the operator out for long. Against many addresses guessing together, more than
   GLOBAL_FAILS wrong PINs within an hour hold every client for 15 minutes. */
import type { Sql } from "../sql";

export const FREE_FAILS = 3;
const HOLD_BASE_S = 5, HOLD_MAX_S = 15 * 60;
export const FORGET_AFTER_S = 3600;
export const GLOBAL_FAILS = 100;

export const holdFor = (fails: number) => fails <= FREE_FAILS ? 0 : Math.min(HOLD_MAX_S, HOLD_BASE_S * 2 ** (fails - FREE_FAILS - 1));

interface Row { fails: number; next_at: number; last_at: number }

/** Seconds this client must still wait before it may try a PIN; 0 when it may try now. */
export function waitFor(sql: Sql, client: string, now: number): number {
  const total = sql.one<{ n: number | null }>("SELECT SUM(fails) AS n FROM pin_guard WHERE last_at > ?", now - FORGET_AFTER_S)?.n ?? 0;
  if (total >= GLOBAL_FAILS) {
    const newest = sql.one<{ at: number }>("SELECT MAX(last_at) AS at FROM pin_guard")!.at;
    return Math.max(1, newest + HOLD_MAX_S - now);
  }
  const row = sql.one<Row>("SELECT fails, next_at, last_at FROM pin_guard WHERE client = ?", client);
  if (!row || now - row.last_at > FORGET_AFTER_S) return 0;
  return Math.max(0, row.next_at - now);
}

/** Books a wrong PIN; returns how long the client waits before the next attempt. */
export function failed(sql: Sql, client: string, now: number): number {
  const row = sql.one<Row>("SELECT fails, next_at, last_at FROM pin_guard WHERE client = ?", client);
  const fails = (row && now - row.last_at <= FORGET_AFTER_S ? row.fails : 0) + 1;
  const wait = holdFor(fails);
  sql.run(`INSERT INTO pin_guard (client, fails, next_at, last_at) VALUES (?, ?, ?, ?)
    ON CONFLICT(client) DO UPDATE SET fails = excluded.fails, next_at = excluded.next_at, last_at = excluded.last_at`,
  client, fails, now + wait, now);
  sql.run("DELETE FROM pin_guard WHERE last_at < ?", now - 86_400);
  return wait;
}

export function succeeded(sql: Sql, client: string): void {
  sql.run("DELETE FROM pin_guard WHERE client = ?", client);
}
