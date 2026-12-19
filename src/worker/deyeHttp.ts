import type { Env } from "./env";

async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function metaGet(env: Env, k: string): Promise<string | null> {
  const row = await env.DB.prepare("SELECT v FROM meta WHERE k = ?").bind(k).first<{ v: string }>();
  return row ? row.v : null;
}
async function metaGetAll<K extends string>(env: Env, keys: readonly K[]): Promise<Record<K, string | null>> {
  const { results } = await env.DB.prepare(`SELECT k, v FROM meta WHERE k IN (${keys.map(() => "?").join(",")})`)
    .bind(...keys).all<{ k: K; v: string }>();
  const found = new Map(results.map((r) => [r.k, r.v]));
  return Object.fromEntries(keys.map((k) => [k, found.get(k) ?? null])) as Record<K, string | null>;
}
const LOGIN_FAIL_KEYS = ["deye_login_fails", "deye_login_fail_at", "deye_login_fail_msg"] as const;
// The token and any login hold survive Worker restarts.
export const DEYE_AUTH_HOLD = "DEYE_AUTH_HOLD";
function authHoldError(msg: string): Error { const e: any = new Error(msg); e.code = DEYE_AUTH_HOLD; return e; }
export const isAuthHold = (e: any) => !!e && e.code === DEYE_AUTH_HOLD;
// An error envelope that names auth as the reason (token/appId/credentials).
export const isAuthEnvelope = (d: any) =>
  !!d && (d.code === 1006 || d.code === 2002 || /^2101/.test(String(d.code || "")) || /auth|token/i.test(String(d.msg || "")));
let memTok: { token: string; exp: number; at: number } | null = null;
let loginInflight: Promise<string> | null = null; // single-flight: concurrent callers share one login
const LOGIN_HOLD_BASE_S = 60;          // first hold after a failed login
const LOGIN_HOLD_MAX_S = 6 * 3600;     // ceiling; also applied when Deye says ≤2 attempts remain
const MIN_RELOGIN_AGE_S = 600;         // a token this young is not the problem — don't re-login on an error retry
const loginHoldFor = (fails: number, remaining: number | null) =>
  remaining != null && remaining <= 2 ? LOGIN_HOLD_MAX_S : Math.min(LOGIN_HOLD_MAX_S, LOGIN_HOLD_BASE_S * 2 ** Math.max(0, fails - 1));

async function readTokenFromDb(env: Env): Promise<{ token: string; exp: number; at: number } | null> {
  const m = await metaGetAll(env, ["deye_token", "deye_token_exp", "deye_token_at"] as const);
  return m.deye_token ? { token: m.deye_token, exp: parseInt(m.deye_token_exp || "0", 10), at: parseInt(m.deye_token_at || "0", 10) } : null;
}

// Prefer any newer stored token before attempting to log in again.
async function getToken(env: Env, rejected?: string, explicitAuth = false): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const fresh = (t: { token: string; exp: number } | null) => !!t && t.exp > now + 86400 && t.token !== rejected;
  if (fresh(memTok)) return memTok!.token;
  const db = await readTokenFromDb(env);
  if (fresh(db)) { memTok = db; return db!.token; }
  if (rejected && !explicitAuth && db && db.token === rejected && now - db.at < MIN_RELOGIN_AGE_S) {
    throw authHoldError(`Deye rejected a token issued ${now - db.at}s ago — not re-logging in (upstream error, not auth)`);
  }
  if (!loginInflight) {
    loginInflight = login(env, now).finally(() => { loginInflight = null; });
  }
  return loginInflight;
}

async function login(env: Env, now: number): Promise<string> {
  // Honour a hold left by a previous failure.
  const { deye_login_fails: failsRaw, deye_login_fail_at: failAtRaw, deye_login_fail_msg: failMsg } = await metaGetAll(env, LOGIN_FAIL_KEYS);
  const fails = Number(failsRaw) || 0;
  if (fails > 0) {
    const m = /(\d+)\s*attempt/i.exec(failMsg || "");
    const hold = loginHoldFor(fails, m ? Number(m[1]) : null);
    const left = Number(failAtRaw || 0) + hold - now;
    if (left > 0) throw authHoldError(`Deye login on hold ${left}s (${fails} failed attempt(s), last: ${failMsg || "?"}) — check DEYE_* secrets`);
  }

  const companyId = env.DEYE_COMPANY_ID;
  if (companyId != null && !/^\d+$/.test(companyId)) throw new Error("DEYE_COMPANY_ID must be numeric");
  const body = {
    appSecret: env.DEYE_APP_SECRET,
    email: env.DEYE_EMAIL,
    password: await sha256Hex(env.DEYE_PASSWORD),
    ...(companyId != null && { companyId: Number(companyId) }),
  };
  const res = await deyeFetch(env, `/account/token?appId=${encodeURIComponent(env.DEYE_APP_ID)}`, { "Content-Type": "application/json" }, JSON.stringify(body));
  const data: any = await readDeyeJson(res, "/account/token");
  const value = data?.accessToken ?? data?.token;
  const token = res.ok && data?.success !== false && typeof value === "string" ? value.trim().replace(/^Bearer\s+/i, "") : "";
  // the relay's own refusal/outage says nothing about the credentials — never feed the auth hold
  if (!token && data?.code === "relay") throw new Error(`Deye relay: ${String(data.msg || "").slice(0, 80)}`);
  if (!token) {
    const msg = String(data.msg || data.message || data.code || res.status);
    await env.DB.batch([
      env.DB.prepare("INSERT INTO meta (k,v) VALUES ('deye_login_fails',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").bind(String(fails + 1)),
      env.DB.prepare("INSERT INTO meta (k,v) VALUES ('deye_login_fail_at',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").bind(String(now)),
      env.DB.prepare("INSERT INTO meta (k,v) VALUES ('deye_login_fail_msg',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").bind(msg.slice(0, 200)),
    ]);
    throw authHoldError(`Deye token failed: ${msg}`);
  }

  const expiry = Number(data.expiresIn);
  const ttl = Number.isFinite(expiry) && expiry > 0 ? expiry : 5184000;
  const stmts = [
    env.DB.prepare("INSERT INTO meta (k,v) VALUES ('deye_token',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").bind(token),
    env.DB.prepare("INSERT INTO meta (k,v) VALUES ('deye_token_exp',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").bind(String(now + ttl)),
    env.DB.prepare("INSERT INTO meta (k,v) VALUES ('deye_token_at',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").bind(String(now)),
  ];
  await env.DB.batch(stmts);
  memTok = { token, exp: now + ttl, at: now };
  // A login that *succeeds* does not prove the credentials are right for the API
  // (wrong region/account tokens are issued fine and then rejected). The failure
  // record is cleared only once a real API call succeeds with this token.
  if (fails > 0) loginFailsPending = true;
  return token;
}
let loginFailsPending = false;

// A refreshed token was rejected again: the problem is not token age, and a
// login every call would be an unbounded, lockout-walking loop. Record it as a
// failure so the exponential hold takes over.
async function markRefreshUseless(env: Env, why: string) {
  const now = Math.floor(Date.now() / 1000);
  const fails = Number(await metaGet(env, "deye_login_fails")) || 0;
  await env.DB.batch([
    env.DB.prepare("INSERT INTO meta (k,v) VALUES ('deye_login_fails',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").bind(String(fails + 1)),
    env.DB.prepare("INSERT INTO meta (k,v) VALUES ('deye_login_fail_at',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").bind(String(now)),
    env.DB.prepare("INSERT INTO meta (k,v) VALUES ('deye_login_fail_msg',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").bind(`token refreshed but still rejected: ${why}`.slice(0, 200)),
  ]);
  loginFailsPending = true;
}

// Login-health snapshot for /api/_health (never triggers a login).
export async function loginStatus(env: Env): Promise<{ fails: number; failAt: number | null; msg: string | null; holdUntil: number | null }> {
  const { deye_login_fails: failsRaw, deye_login_fail_at: failAtRaw, deye_login_fail_msg: failMsg } = await metaGetAll(env, LOGIN_FAIL_KEYS);
  const fails = Number(failsRaw) || 0;
  if (!fails) return { fails: 0, failAt: null, msg: null, holdUntil: null };
  const m = /(\d+)\s*attempt/i.exec(failMsg || "");
  const failAt = Number(failAtRaw || 0);
  return { fails, failAt, msg: failMsg, holdUntil: failAt + loginHoldFor(fails, m ? Number(m[1]) : null) };
}

// Keep upstream response text out of logs and public errors.
export class DeyeNonJsonError extends Error {
  constructor(message: string, readonly detail: string) { super(message); this.name = "DeyeNonJsonError"; }
}

// A configured relay is used only after a non-JSON CDN block.
const RELAY_STICKY_MS = 15 * 60 * 1000;
let relayUntil = 0;
export const isCdnBlock = (r: Response) => r.status === 403 && !/json/i.test(r.headers.get("content-type") || "");
async function deyeFetch(env: Env, pathQ: string, headers: Record<string, string>, body: string): Promise<Response> {
  const go = (base: string, h: Record<string, string>) =>
    fetch(base.replace(/\/+$/, "") + pathQ, { method: "POST", headers: h, body, signal: AbortSignal.timeout(15000) });
  const relay = env.DEYE_RELAY_URL?.replace(/\/+$/, "");
  const viaRelay = async () => go(relay!, { ...headers, "x-relay-key": await sha256Hex("deye-relay:" + env.DEYE_APP_SECRET) });
  if (relay && Date.now() < relayUntil) return viaRelay();
  const res = await go(env.DEYE_BASE_URL, headers);
  if (!relay || !isCdnBlock(res)) return res;
  await res.body?.cancel();
  relayUntil = Date.now() + RELAY_STICKY_MS;
  return viaRelay();
}

export async function readDeyeJson(res: Response, path: string): Promise<any> {
  const text = await res.text();
  try { return JSON.parse(text); }
  catch { throw new DeyeNonJsonError(describeNonJson(res.status, res.headers, path), nonJsonExcerpt(text)); }
}

const headerToken = (v: string | null) => (v ? v.replace(/[^A-Za-z0-9 ._-]/g, "").trim().slice(0, 40) : "");
export function describeNonJson(status: number, headers: Headers, path: string): string {
  const via = [headers.get("server"), headers.get("x-cache"), headers.get("x-amz-cf-pop")].map(headerToken).filter(Boolean).join(" · ");
  return `Deye ${path} HTTP ${status} non-JSON${via ? ` (${via})` : ""}`;
}

export function nonJsonExcerpt(text: string): string {
  const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(text)?.[1];
  return (title ?? text.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim().slice(0, 120) || "(empty body)";
}

export async function apiPost(env: Env, path: string, payload: Record<string, unknown>): Promise<any> {
  let token = await getToken(env);
  const call = (t: string) =>
    deyeFetch(env, path, { "Content-Type": "application/json", Authorization: "Bearer " + t.replace(/^Bearer\s+/i, "") }, JSON.stringify(payload || {}))
      .then(async (r) => {
        const data = await readDeyeJson(r, path);
        return r.ok ? data : { ...data, status: r.status, success: false };
      });

  let data = await call(token);
  // Deye may report token expiry as HTTP 500 rather than an auth code.
  const isExplicitAuth = (d: any) =>
    !!d && (d.code === 1006 || d.code === 2002 || String(d.code) === "2101019" || /token/i.test(String(d.msg || "")));
  const isAuthFailed = (d: any) => isExplicitAuth(d) || (!!d && typeof d.status === "number" && d.status >= 400);
  if (isAuthFailed(data)) {
    const rejected = token;
    try { token = await getToken(env, rejected, isExplicitAuth(data)); }
    catch (e) { console.warn("deye: no token refresh for error envelope", (e as Error).message); return data; }
    data = await call(token);
    if (isAuthFailed(data) && token !== rejected && memTok && memTok.token === token && Math.floor(Date.now() / 1000) - memTok.at < MIN_RELOGIN_AGE_S) {
      // Fresh token, still rejected → not an expiry. Persist so the hold engages.
      await markRefreshUseless(env, `${data.code || data.status || ""} ${data.msg || ""}`.trim()).catch(() => {});
    }
  }
  const trulyOk = !!data && data.success !== false && !(typeof data.status === "number" && data.status >= 400);
  if (loginFailsPending && trulyOk) {
    loginFailsPending = false;
    await env.DB.prepare("DELETE FROM meta WHERE k IN ('deye_login_fails','deye_login_fail_at','deye_login_fail_msg')").run().catch(() => {});
  }
  return data;
}
