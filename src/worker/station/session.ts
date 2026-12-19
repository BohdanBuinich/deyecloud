/* Operator sessions: a signed cookie that names the session epoch, and a PIN guard.

   The cookie is `<issued>.<epoch>.<hmac>`, valid for a year; "sign out everywhere"
   raises the epoch. The HMAC key is derived from SESSION_SECRET and the PIN, so a new
   PIN also signs everyone out. Three wrong PINs are free, then each waits 5 s, doubling
   to 15 min; the wait is booked when an attempt starts. */
import { loginError, type LoginError } from "../../shared/auth";
import { operatorReady, type StationEnv } from "./config";
import type { Sql } from "./sql";
import { timingSafeEq } from "./timingSafe";

export const COOKIE = "deye_auth";
export const COOKIE_MAX_AGE = 31_536_000;
const SCHEME = "deye-station-v1:";
const FREE_FAILS = 3, HOLD_BASE_S = 5, HOLD_MAX_S = 15 * 60;
const holdFor = (fails: number) => fails < FREE_FAILS ? 0 : Math.min(HOLD_MAX_S, HOLD_BASE_S * 2 ** (fails - FREE_FAILS));

async function hmacHex(secret: string, msg: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(msg));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function token(env: { APP_PIN: string; SESSION_SECRET: string }, issued: number, epoch: number) {
  const key = await hmacHex(env.SESSION_SECRET, `deye-session-key|${env.APP_PIN}`);
  return `${issued}.${epoch}.${await hmacHex(key, `${SCHEME}${issued}.${epoch}`)}`;
}

const epochOf = (sql: Sql) => sql.one<{ epoch: number }>("SELECT epoch FROM auth")!.epoch;

function cookieOf(req: Request): string {
  return /(?:^|;\s*)deye_auth=([^;]+)/.exec(req.headers.get("Cookie") ?? "")?.[1] ?? "";
}

export async function isOperator(sql: Sql, env: StationEnv, req: Request, now: number): Promise<boolean> {
  if (!operatorReady(env)) return false;
  const cookie = cookieOf(req);
  const [issued, epoch] = cookie.split(".").map(Number);
  if (cookie.split(".").length !== 3 || !Number.isInteger(issued) || !Number.isInteger(epoch)) return false;
  if (issued > now + 60 || now - issued > COOKIE_MAX_AGE || epoch !== epochOf(sql)) return false;
  return timingSafeEq(cookie, await token(env, issued, epoch));
}

export type LoginOutcome =
  | { ok: true; cookie: string }
  | { ok: false; status: 401 | 429 | 503; error: LoginError; retryAfter?: number };

export async function login(sql: Sql, env: StationEnv, pin: unknown, now: number, secure: boolean): Promise<LoginOutcome> {
  if (!operatorReady(env)) return { ok: false, status: 503, error: loginError.notConfigured };
  const guard = sql.one<{ pin_fails: number; pin_next: number }>("SELECT pin_fails, pin_next FROM auth")!;
  if (now < guard.pin_next) return { ok: false, status: 429, error: loginError.rateLimited, retryAfter: guard.pin_next - now };
  const fails = guard.pin_fails + 1;
  if (typeof pin !== "string" || !timingSafeEq(pin, env.APP_PIN)) {
    sql.run("UPDATE auth SET pin_fails = ?, pin_next = ?", fails, now + holdFor(fails));
    return { ok: false, status: 401, error: loginError.invalidPin, retryAfter: holdFor(fails) };
  }
  sql.run("UPDATE auth SET pin_fails = 0, pin_next = 0");
  const value = await token(env, now, epochOf(sql));
  return { ok: true, cookie: `${COOKIE}=${value}; Path=/; HttpOnly${secure ? "; Secure" : ""}; SameSite=Lax; Max-Age=${COOKIE_MAX_AGE}` };
}

export const clearCookie = (secure: boolean) => `${COOKIE}=; Path=/; HttpOnly${secure ? "; Secure" : ""}; SameSite=Lax; Max-Age=0`;

/** Signs every device out. */
export function revokeSessions(sql: Sql): number {
  sql.run("UPDATE auth SET epoch = epoch + 1");
  return epochOf(sql);
}
