/* Operator sessions: a signed cookie that names the session epoch and when it was issued,
   valid for a year. "Sign out everywhere" raises the epoch. The signing key includes the
   PIN, so a new PIN signs everyone out too. */
import { DAY_S } from "../../../shared/durations";
import type { Context } from "hono";
import { deleteCookie, getSignedCookie, setSignedCookie } from "hono/cookie";
import type { CookieOptions } from "hono/utils/cookie";
import type { OperatorSecrets } from "../config";
import type { Sql } from "../storage/sql";

const COOKIE = "deye_auth";
const MAX_AGE_S = 365 * DAY_S;

const signingKey = ({ SESSION_SECRET, APP_PIN }: OperatorSecrets) => `${SESSION_SECRET}|${APP_PIN}`;
const epochOf = (sql: Sql) => sql.one<{ epoch: number }>("SELECT epoch FROM auth")!.epoch;
const options = (c: Context): CookieOptions => ({
  path: "/",
  httpOnly: true,
  secure: new URL(c.req.url).protocol === "https:",
  sameSite: "Lax",
});

export const startSession = (c: Context, sql: Sql, secrets: OperatorSecrets, now: number): Promise<void> =>
  setSignedCookie(c, COOKIE, `${epochOf(sql)}.${now}`, signingKey(secrets), { ...options(c), maxAge: MAX_AGE_S });

export async function hasSession(c: Context, sql: Sql, secrets: OperatorSecrets, now: number): Promise<boolean> {
  const value = await getSignedCookie(c, signingKey(secrets), COOKIE);
  if (!value) return false;
  const [epoch, issued] = value.split(".").map(Number);
  return epoch === epochOf(sql) && now - issued <= MAX_AGE_S;
}

export function endSession(c: Context): void {
  deleteCookie(c, COOKIE, options(c));
}

/** Signs every device out; returns the new epoch. */
export function revokeSessions(sql: Sql): number {
  sql.run("UPDATE auth SET epoch = epoch + 1");
  return epochOf(sql);
}
