/* The Deye account's token. It lives in `deye_auth` and survives restarts.

   A failed login starts a hold (60 s, doubling to 6 h; 6 h at once when Deye says two
   attempts or fewer remain), because repeated failures lock the account. A token issued
   less than ten minutes ago is not the cause of a merely suspect answer, so it is not
   replaced for one. */
import { sha256Hex } from "../crypto";
import type { Sql } from "../station/storage/sql";
import { text } from "./envelope";
import type { DeyeTransport } from "./transport";

export interface LoginConfig {
  appId: string;
  appSecret: string;
  email: string;
  password: string;
  companyId?: string;
}

/** Logins are on hold, or a fresh token was rejected again: retrying would lock the account. */
export class DeyeAuthHold extends Error {
  constructor(message: string) { super(message); this.name = "DeyeAuthHold"; }
}

export interface LoginStatus { fails: number; failAt: number | null; msg: string | null; holdUntil: number | null }

const TOKEN_MARGIN_S = 86_400;
const TOKEN_TTL_S = 60 * 86_400;
const YOUNG_TOKEN_S = 600;
const HOLD_BASE_S = 60, HOLD_MAX_S = 6 * 3600;
const PATH = "/account/token";

interface Stored { token: string | null; expires_at: number | null; issued_at: number | null; fails: number; fail_at: number | null; fail_msg: string | null }

function holdFor(fails: number, msg: string | null): number {
  const attemptsLeft = /(\d+)\s*attempt/i.exec(msg ?? "")?.[1];
  return attemptsLeft && Number(attemptsLeft) <= 2 ? HOLD_MAX_S : Math.min(HOLD_MAX_S, HOLD_BASE_S * 2 ** (fails - 1));
}

export class DeyeLogin {
  private running: Promise<string> | null = null;

  constructor(private readonly cfg: LoginConfig, private readonly sql: Sql,
    private readonly transport: DeyeTransport, private readonly now: () => number) {}

  private stored(): Stored { return this.sql.one<Stored>("SELECT * FROM deye_auth")!; }

  status(): LoginStatus {
    const { fails, fail_at, fail_msg } = this.stored();
    return fails ? { fails, failAt: fail_at, msg: fail_msg, holdUntil: (fail_at ?? 0) + holdFor(fails, fail_msg) }
      : { fails: 0, failAt: null, msg: null, holdUntil: null };
  }

  /** The stored token, or one from a new login. */
  async token(): Promise<string> {
    const { token, expires_at } = this.stored();
    return token && (expires_at ?? 0) > this.now() + TOKEN_MARGIN_S ? token : this.logIn();
  }

  /** A token to use instead of `rejected`; `certain` when Deye said that it is bad. */
  async replace(rejected: string, certain: boolean): Promise<string> {
    const { token, issued_at } = this.stored();
    if (token && token !== rejected) return token;
    const age = this.now() - (issued_at ?? 0);
    if (!certain && age < YOUNG_TOKEN_S) throw new DeyeAuthHold(`Deye rejected a token issued ${age}s ago; not logging in again`);
    return this.logIn();
  }

  /** A call was refused with a new token too, or the login itself failed. */
  recordFailure(msg: string): void {
    this.sql.run("UPDATE deye_auth SET fails = fails + 1, fail_at = ?, fail_msg = ?", this.now(), msg.slice(0, 200));
  }

  /** An API call succeeded. Only that clears the record: a login that succeeds does not
   *  prove the credentials suit the API (a wrong region still issues tokens). */
  recordSuccess(): void {
    if (this.stored().fails) this.sql.run("UPDATE deye_auth SET fails = 0, fail_at = NULL, fail_msg = NULL");
  }

  private logIn(): Promise<string> {
    this.running ??= this.requestToken().finally(() => { this.running = null; });
    return this.running;
  }

  private async requestToken(): Promise<string> {
    const now = this.now();
    const { fails, msg: reason, holdUntil } = this.status();
    if (holdUntil != null && holdUntil > now) {
      throw new DeyeAuthHold(`Deye login on hold ${holdUntil - now}s after ${fails} failed attempt(s): ${reason ?? "?"}`);
    }
    const { appId, appSecret, email, password, companyId } = this.cfg;
    if (companyId != null && !/^\d+$/.test(companyId)) throw new Error("DEYE_COMPANY_ID must be numeric");
    const answer = await this.transport.post(PATH,
      { appSecret, email, password: sha256Hex(password), ...(companyId != null && { companyId: Number(companyId) }) },
      { query: `?${new URLSearchParams({ appId }).toString()}` });
    // The relay refusing says nothing about the credentials: it never feeds the hold.
    if (answer.code === "relay") throw new Error(`Deye relay: ${text(answer.msg).slice(0, 80)}`);
    const token = answer.success === false ? "" : text(answer.accessToken ?? answer.token).trim().replace(/^Bearer\s+/i, "");
    if (!token) {
      const msg = text(answer.msg ?? answer.message) || text(answer.code) || text(answer.status) || "no token";
      this.recordFailure(msg);
      throw new DeyeAuthHold(`Deye login failed: ${msg}`);
    }
    const ttl = Number(answer.expiresIn) > 0 ? Number(answer.expiresIn) : TOKEN_TTL_S;
    this.sql.run("UPDATE deye_auth SET token = ?, expires_at = ?, issued_at = ?", token, now + ttl, now);
    return token;
  }
}
