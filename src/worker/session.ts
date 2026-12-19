import type { Hono, Handler } from "hono";
import { loginError } from "../shared/auth";
import { buildingOperatorReady } from "./buildingAccess";
import { timingSafeEq } from "./timingSafeEq";
import type { ApiEnv, Env } from "./env";

const AUTH_COOKIE_MAX_AGE = 31536000; // 1 year, seconds

type SessionRole = "operator" | "public";
const AUTH_SCHEME = "deye-monitor-v4:";
async function hmacHex(secret: string, msg: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(msg));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
let cachedSignKey: { src: string; key: string } | undefined;
type Credentials = { APP_PIN: string; SESSION_SECRET: string };
async function signKey(credentials: Credentials): Promise<string> {
  const label = `deye-session-key|${credentials.APP_PIN}`;
  const src = `${credentials.SESSION_SECRET}\u0000${label}`;
  if (cachedSignKey?.src === src) return cachedSignKey.key;
  const key = await hmacHex(credentials.SESSION_SECRET, label);
  cachedSignKey = { src, key };
  return key;
}
async function authToken(env: Credentials, epoch: number, iat = Math.floor(Date.now() / 1000)): Promise<string> {
  const value = `${iat}.${epoch}`;
  return `${value}.${await hmacHex(await signKey(env), AUTH_SCHEME + value)}`;
}
function getCookie(req: Request, name: string): string | null {
  const m = (req.headers.get("Cookie") || "").match(new RegExp("(?:^|; )" + name + "=([^;]+)"));
  return m ? m[1] : null;
}
// Other isolates see a revocation within one minute; refresh failures deny access.
const EPOCH_TTL_MS = 60_000;
let epochCache: { v: number; at: number } | null = null;
async function readEpoch(env: Env): Promise<number> {
  const row = (await env.DB.prepare("SELECT v FROM meta WHERE k='auth_epoch'").first()) as { v: string } | null;
  const v = Number(row?.v ?? 0);
  if (!Number.isInteger(v) || v < 0) throw new Error("bad auth_epoch");
  epochCache = { v, at: Date.now() };
  return v;
}
async function authEpoch(env: Env): Promise<number | null> {
  if (epochCache && Date.now() - epochCache.at < EPOCH_TTL_MS) return epochCache.v;
  try { return await readEpoch(env); }
  catch { return null; }
}
async function sessionRole(req: Request, env: Env): Promise<SessionRole> {
  if (!buildingOperatorReady(env)) return "public";
  const cookie = getCookie(req, "deye_auth") || "";
  const parts = cookie.split(".");
  if (parts.length !== 3) return "public";
  const iat = Number(parts[0]), ep = Number(parts[1]);
  const now = Math.floor(Date.now() / 1000);
  if (!Number.isInteger(iat) || !Number.isInteger(ep) || iat > now + 60 || now - iat > AUTH_COOKIE_MAX_AGE) return "public";
  if (!timingSafeEq(cookie, await authToken(env, ep, iat))) return "public";
  let cur = await authEpoch(env);
  // epochs only grow: a genuine cookie from a newer epoch means our cached copy is behind
  // (logout_all ran on another isolate) — re-read now instead of bouncing a fresh login
  if (cur != null && ep > cur) cur = await readEpoch(env).catch(() => null);
  return cur != null && ep === cur ? "operator" : "public";
}
export async function isOperator(req: Request, env: Env): Promise<boolean> {
  return (await sessionRole(req, env)) === "operator";
}

// Claim attempts atomically; denied attempts do not extend the hold.
const PIN_FREE_FAILS = 3;
const PIN_HOLD_BASE_S = 5;
const PIN_HOLD_MAX_S = 15 * 60;
const pinHoldFor = (fails: number) => (fails < PIN_FREE_FAILS ? 0 : Math.min(PIN_HOLD_MAX_S, PIN_HOLD_BASE_S * 2 ** (fails - PIN_FREE_FAILS)));
async function pinClaim(env: Env): Promise<{ ok: boolean; fails: number; retryAfter: number; claimed?: string }> {
  const now = Math.floor(Date.now() / 1000);
  for (let attempt = 0; attempt < 3; attempt++) { // CAS retry — loses only to another live claim
    const row = (await env.DB.prepare("SELECT v FROM meta WHERE k='pin_guard'").first()) as { v: string } | null;
    const [fRaw, naRaw] = row ? String(row.v).split("|") : ["0", "0"];
    const fails = Number(fRaw) || 0, nextAllowed = Number(naRaw) || 0;
    if (now < nextAllowed) return { ok: false, fails, retryAfter: nextAllowed - now };
    // Claim slot fails+1, and pre-book the hold that a miss would earn. (Success
    // deletes the row, so a correct PIN never waits on its own hold.)
    const nv = `${fails + 1}|${now + pinHoldFor(fails + 1)}`;
    const r = row
      ? await env.DB.prepare("UPDATE meta SET v=? WHERE k='pin_guard' AND v=?").bind(nv, row.v).run()
      : await env.DB.prepare("INSERT INTO meta (k,v) VALUES ('pin_guard',?) ON CONFLICT(k) DO NOTHING").bind(nv).run();
    if (r.meta.changes > 0) return { ok: true, fails: fails + 1, retryAfter: 0, claimed: nv };
  }
  return { ok: false, fails: -1, retryAfter: PIN_HOLD_BASE_S }; // contended: deny without changing state
}

export function mountSessionRoutes(app: Hono<ApiEnv>) {
  app.post("/api/login", async (c) => {
    const env = c.env;
    if (!buildingOperatorReady(env)) return c.json({ ok: false, error: loginError.notConfigured }, 503);
    const body = await c.req.json<{ pin?: unknown } | null>().catch(() => null);
    const pin = body?.pin;
    const g = await pinClaim(env);
    if (!g.ok) {
      c.header("Retry-After", String(g.retryAfter));
      return c.json({ ok: false, error: loginError.rateLimited, retryAfter: g.retryAfter }, 429);
    }
    if (typeof pin !== "string" || !timingSafeEq(pin, env.APP_PIN)) {
      const next = pinHoldFor(g.fails);
      return c.json({ ok: false, error: loginError.invalidPin, retryAfter: next }, 401);
    }
    await env.DB.prepare("DELETE FROM meta WHERE k='pin_guard' AND v=?").bind(g.claimed).run();
    let epoch: number;
    try { epoch = await readEpoch(env); } // fresh, never the cache: a new login must carry the current epoch
    catch { return c.json({ ok: false, error: loginError.unavailable }, 503); }
    const tok = await authToken(env, epoch);
    const secure = new URL(c.req.url).protocol === "https:" ? "; Secure" : "";
    c.header("Set-Cookie", `deye_auth=${tok}; Path=/; HttpOnly${secure}; SameSite=Lax; Max-Age=${AUTH_COOKIE_MAX_AGE}`);
    return c.json({ ok: true, session: { authed: true, role: "operator", building: true } });
  });

  app.get("/api/session", async (c) => {
    const role = await sessionRole(c.req.raw, c.env);
    return c.json({ authed: true, role, building: true });
  });

  app.post("/api/logout", (c) => {
    const secure = new URL(c.req.url).protocol === "https:" ? "; Secure" : "";
    c.header("Set-Cookie", `deye_auth=; Path=/; HttpOnly${secure}; SameSite=Lax; Max-Age=0`);
    return c.json({ ok: true });
  });
}

// Revoke every session (the caller's too): each device has to enter the PIN again.
export const revokeSessions: Handler<ApiEnv> = async (c) => {
  const row = (await c.env.DB.prepare(
    "INSERT INTO meta (k,v) VALUES ('auth_epoch','1') ON CONFLICT(k) DO UPDATE SET v = CAST(CAST(meta.v AS INTEGER) + 1 AS TEXT) RETURNING v",
  ).first()) as { v: string };
  epochCache = { v: Number(row.v), at: Date.now() };
  c.header("Set-Cookie", "deye_auth=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0");
  return c.json({ ok: true, epoch: Number(row.v), note: "other isolates pick this up within a minute" });
};
