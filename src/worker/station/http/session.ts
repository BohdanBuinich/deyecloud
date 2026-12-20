/* Operator sessions: a signed cookie that names the session epoch.

   The cookie value is `<issued>.<epoch>.<hmac>`, valid for a year. "Sign out
   everywhere" raises the epoch. The HMAC key is derived from SESSION_SECRET and the
   PIN, so a new PIN signs everyone out too. */
import { hmacHex, sameSecret } from "../../crypto";
import type { Sql } from "../sql";

export const COOKIE = "deye_auth";
export const COOKIE_MAX_AGE = 31_536_000;
const SCHEME = "deye-station-v1:";

export interface Secrets { APP_PIN: string; SESSION_SECRET: string }

async function token(env: Secrets, issued: number, epoch: number): Promise<string> {
  const key = await hmacHex(env.SESSION_SECRET, `deye-session-key|${env.APP_PIN}`);
  return `${issued}.${epoch}.${await hmacHex(key, `${SCHEME}${issued}.${epoch}`)}`;
}

const epochOf = (sql: Sql) => sql.one<{ epoch: number }>("SELECT epoch FROM auth")!.epoch;

export async function validSession(sql: Sql, env: Secrets, cookie: string | undefined, now: number): Promise<boolean> {
  const parts = (cookie ?? "").split(".");
  const [issued, epoch] = parts.map(Number);
  if (parts.length !== 3 || !Number.isInteger(issued) || !Number.isInteger(epoch)) return false;
  if (issued > now + 60 || now - issued > COOKIE_MAX_AGE || epoch !== epochOf(sql)) return false;
  return sameSecret(cookie!, await token(env, issued, epoch));
}

export const newSession = (sql: Sql, env: Secrets, now: number) => token(env, now, epochOf(sql));

/** Signs every device out; returns the new epoch. */
export function revokeSessions(sql: Sql): number {
  sql.run("UPDATE auth SET epoch = epoch + 1");
  return epochOf(sql);
}

/** A stable, unreadable name for a client address: the PIN guard never stores addresses. */
export async function clientKey(secret: string, address: string | null): Promise<string> {
  return (await hmacHex(secret, `pin-guard|${address ?? "unknown"}`)).slice(0, 20);
}
