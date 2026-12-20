/* Deye Open API transport: the bearer token, the login hold and the relay.

   The token lives in `deye_auth` and survives restarts. A failed login starts a hold
   (60 s, doubling to 6 h; 6 h at once when Deye says two attempts or fewer remain),
   because repeated failures lock the Deye account. A token issued less than ten
   minutes ago is not the cause of a generic error, so it is not replaced. A Deye
   CDN block (non-JSON 403) moves requests to the configured relay for 15 minutes. */
import { fetchWithin } from "../fetchWithin";
import type { Sql } from "../station/sql";

export interface DeyeConfig {
  baseUrl: string;
  relayUrl?: string;
  appId: string;
  appSecret: string;
  email: string;
  password: string;
  companyId?: string;
  stationId: number;
}

/** Logins are on hold, or a fresh token was rejected again: retrying would lock the account. */
export class DeyeAuthHold extends Error {
  constructor(message: string) { super(message); this.name = "DeyeAuthHold"; }
}

/** Deye or a proxy answered with something other than JSON. `detail` stays out of public errors. */
export class DeyeNonJsonError extends Error {
  constructor(message: string, readonly detail: string) { super(message); this.name = "DeyeNonJsonError"; }
}

const TOKEN_MARGIN_S = 86_400;
const MIN_RELOGIN_AGE_S = 600;
const HOLD_BASE_S = 60, HOLD_MAX_S = 6 * 3600;
const RELAY_STICKY_S = 15 * 60;
const TIMEOUT_MS = 15_000;

interface AuthRow { token: string | null; expires_at: number | null; issued_at: number | null; fails: number; fail_at: number | null; fail_msg: string | null }

const holdFor = (fails: number, msg: string | null) => {
  const left = /(\d+)\s*attempt/i.exec(msg ?? "");
  return left && Number(left[1]) <= 2 ? HOLD_MAX_S : Math.min(HOLD_MAX_S, HOLD_BASE_S * 2 ** Math.max(0, fails - 1));
};

async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Deye code for a call this account may not make: an answer, not a bad token. */
const NO_PERMISSION = "2101042";
const codeOf = (d: any) => (typeof d?.code === "string" || typeof d?.code === "number" ? String(d.code) : "");
/** Deye says in so many words that the token is bad. */
const explicitAuth = (d: any) => {
  const code = codeOf(d);
  if (code === NO_PERMISSION) return false;
  return code === "1006" || code === "2002" || code.startsWith("2101") || (typeof d?.msg === "string" && /token/i.test(d.msg));
};
/** Worth one fresh token: an explicit rejection, or HTTP 401/403 in JSON. Rate limits and server
    errors are Deye being unavailable; a new login would not help and would count against the account. */
const failed = (d: any) => explicitAuth(d) || d?.status === 401 || d?.status === 403;
const isCdnBlock = (r: Response) => r.status === 403 && !/json/i.test(r.headers.get("content-type") ?? "");

const headerToken = (v: string | null) => (v ? v.replace(/[^A-Za-z0-9 ._-]/g, "").trim().slice(0, 40) : "");
function nonJson(res: Response, path: string, text: string): DeyeNonJsonError {
  const via = [res.headers.get("server"), res.headers.get("x-cache"), res.headers.get("x-amz-cf-pop")].map(headerToken).filter(Boolean).join(" · ");
  const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(text)?.[1];
  const detail = (title ?? text.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim().slice(0, 120) || "(empty body)";
  return new DeyeNonJsonError(`Deye ${path} HTTP ${res.status} non-JSON${via ? ` (${via})` : ""}`, detail);
}

export class Deye {
  private relayUntil = 0;
  private login: Promise<string> | null = null;

  constructor(readonly cfg: DeyeConfig, private readonly sql: Sql,
    private readonly fetchFn: typeof fetch = fetch, private readonly clock: () => number = () => Date.now() / 1000) {}

  private now() { return Math.floor(this.clock()); }
  private auth(): AuthRow { return this.sql.one<AuthRow>("SELECT * FROM deye_auth")!; }

  loginStatus() {
    const a = this.auth();
    if (!a.fails) return { fails: 0, failAt: null, msg: null, holdUntil: null };
    return { fails: a.fails, failAt: a.fail_at, msg: a.fail_msg, holdUntil: (a.fail_at ?? 0) + holdFor(a.fails, a.fail_msg) };
  }

  private recordFailure(msg: string) {
    this.sql.run("UPDATE deye_auth SET fails = fails + 1, fail_at = ?, fail_msg = ?", this.now(), msg.slice(0, 200));
  }

  private async send(path: string, headers: Record<string, string>, body: string): Promise<Response> {
    const go = (base: string, h: Record<string, string>) =>
      fetchWithin(this.fetchFn, base.replace(/\/+$/, "") + path, { method: "POST", headers: h, body }, TIMEOUT_MS);
    const relay = this.cfg.relayUrl?.replace(/\/+$/, "");
    const viaRelay = async () => go(relay!, { ...headers, "x-relay-key": await sha256Hex("deye-relay:" + this.cfg.appSecret) });
    if (relay && this.now() < this.relayUntil) return viaRelay();
    const res = await go(this.cfg.baseUrl, headers);
    if (!relay || !isCdnBlock(res)) return res;
    await res.body?.cancel();
    this.relayUntil = this.now() + RELAY_STICKY_S;
    return viaRelay();
  }

  private async readJson(res: Response, path: string): Promise<any> {
    const text = await res.text();
    try { return JSON.parse(text); } catch { throw nonJson(res, path, text); }
  }

  /** A usable token: the stored one, or a new login. `rejected` is a token Deye just refused. */
  private async token(rejected?: string, explicit = false): Promise<string> {
    const now = this.now();
    const a = this.auth();
    if (a.token && (a.expires_at ?? 0) > now + TOKEN_MARGIN_S && a.token !== rejected) return a.token;
    if (rejected && !explicit && a.token === rejected && now - (a.issued_at ?? 0) < MIN_RELOGIN_AGE_S) {
      throw new DeyeAuthHold(`Deye rejected a token issued ${now - (a.issued_at ?? 0)}s ago; not logging in again`);
    }
    this.login ??= this.doLogin().finally(() => { this.login = null; });
    return this.login;
  }

  private async doLogin(): Promise<string> {
    const now = this.now();
    const a = this.auth();
    if (a.fails) {
      const left = (a.fail_at ?? 0) + holdFor(a.fails, a.fail_msg) - now;
      if (left > 0) throw new DeyeAuthHold(`Deye login on hold ${left}s after ${a.fails} failed attempt(s): ${a.fail_msg ?? "?"}`);
    }
    const { companyId } = this.cfg;
    if (companyId != null && !/^\d+$/.test(companyId)) throw new Error("DEYE_COMPANY_ID must be numeric");
    const body = JSON.stringify({ appSecret: this.cfg.appSecret, email: this.cfg.email, password: await sha256Hex(this.cfg.password),
      ...(companyId != null && { companyId: Number(companyId) }) });
    const path = `/account/token?appId=${encodeURIComponent(this.cfg.appId)}`;
    const res = await this.send(path, { "Content-Type": "application/json" }, body);
    const data = await this.readJson(res, "/account/token");
    const value = data?.accessToken ?? data?.token;
    const token = res.ok && data?.success !== false && typeof value === "string" ? value.trim().replace(/^Bearer\s+/i, "") : "";
    // The relay refusing says nothing about the credentials: it never feeds the hold.
    if (!token && data?.code === "relay") throw new Error(`Deye relay: ${String(data.msg ?? "").slice(0, 80)}`);
    if (!token) {
      const msg = String(data?.msg ?? data?.message ?? data?.code ?? res.status);
      this.recordFailure(msg);
      throw new DeyeAuthHold(`Deye login failed: ${msg}`);
    }
    const ttl = Number(data.expiresIn) > 0 ? Number(data.expiresIn) : 5_184_000;
    // A login that succeeds does not prove the credentials suit the API (a wrong region still issues
    // tokens), so the failure record is cleared only after an API call succeeds.
    this.sql.run("UPDATE deye_auth SET token = ?, expires_at = ?, issued_at = ?", token, now + ttl, now);
    return token;
  }

  /** POST a Deye API call. Error envelopes are returned, with `status` and `success: false` added for HTTP errors. */
  async post(path: string, payload: object): Promise<any> {
    const call = async (t: string) => {
      const res = await this.send(path, { "Content-Type": "application/json", Authorization: "Bearer " + t }, JSON.stringify(payload));
      const data = await this.readJson(res, path);
      return res.ok ? data : { ...data, status: res.status, success: false };
    };
    let token = await this.token();
    let data = await call(token);
    if (failed(data)) {
      const rejected = token;
      try { token = await this.token(rejected, explicitAuth(data)); }
      catch (error) { if (error instanceof DeyeAuthHold) return data; throw error; }
      data = await call(token);
      if (failed(data) && token !== rejected) this.recordFailure(`token refreshed but still rejected: ${data.code ?? data.status ?? ""} ${data.msg ?? ""}`.trim());
    }
    if (data?.success !== false && this.auth().fails && !failed(data)) {
      this.sql.run("UPDATE deye_auth SET fails = 0, fail_at = NULL, fail_msg = NULL");
    }
    return data;
  }
}
