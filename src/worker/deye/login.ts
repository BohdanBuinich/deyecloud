/* The Deye account's token. It lives in `deye_auth`, lasts 60 days and survives restarts.

   A refused login starts a hold (60 s, doubling to 6 h; 6 h at once when Deye says two
   attempts or fewer remain), because repeated failures lock the account. Deye being
   unavailable is no refusal and holds nothing here (see pauses.ts). */
import * as v from "valibot";
import { DAY_S, HOUR_S, MINUTE_S } from "../../shared/durations";
import { backoff } from "../backoff";
import { sha256Hex } from "../crypto";
import type { Sql } from "../station/storage/sql";
import { DeyeHold, DeyeRefusal } from "./errors";
import type { DeyeTransport } from "./transport";
import { Num } from "./values";

export interface LoginConfig {
  appId: string;
  appSecret: string;
  email: string;
  password: string;
  companyId?: string;
}

interface LoginStatus {
  fails: number;
  failAt: number | null;
  msg: string | null;
  holdUntil: number | null;
}

const PATH = "/account/token";
const TOKEN_MARGIN_S = DAY_S;
const TOKEN_TTL_S = 60 * DAY_S;
/** A token younger than this is not replaced on a mere suspicion. */
const YOUNG_TOKEN_S = 10 * MINUTE_S;
const HOLD_BASE_S = MINUTE_S,
  HOLD_MAX_S = 6 * HOUR_S;

const TokenAnswer = v.object({ accessToken: v.pipe(v.string(), v.minLength(1)), expiresIn: Num });

interface Stored {
  token: string | null;
  expires_at: number | null;
  issued_at: number | null;
  fails: number;
  fail_at: number | null;
  fail_msg: string | null;
}

function holdFor(fails: number, msg: string | null): number {
  const attemptsLeft = /(\d+)\s*attempt/i.exec(msg ?? "")?.[1];
  return attemptsLeft && Number(attemptsLeft) <= 2 ? HOLD_MAX_S : backoff(fails, HOLD_BASE_S, HOLD_MAX_S);
}

export class DeyeLogin {
  private running: Promise<string> | null = null;

  constructor(
    private readonly cfg: LoginConfig,
    private readonly sql: Sql,
    private readonly transport: DeyeTransport,
    private readonly now: () => number,
  ) {}

  private stored(): Stored {
    return this.sql.one<Stored>("SELECT * FROM deye_auth")!;
  }

  status(): LoginStatus {
    const { fails, fail_at, fail_msg } = this.stored();
    return fails
      ? { fails, failAt: fail_at, msg: fail_msg, holdUntil: (fail_at ?? 0) + holdFor(fails, fail_msg) }
      : { fails: 0, failAt: null, msg: null, holdUntil: null };
  }

  /** The stored token, or one from a new login. */
  async token(): Promise<string> {
    const { token, expires_at } = this.stored();
    return token && (expires_at ?? 0) > this.now() + TOKEN_MARGIN_S ? token : this.logIn();
  }

  /** A token to use instead of `doubted`; null when a mere suspicion does not justify a login. */
  async replace(doubted: string, doubt: "rejected" | "suspect"): Promise<string | null> {
    const { token, issued_at } = this.stored();
    if (token && token !== doubted) return token;
    if (doubt === "suspect" && this.now() - (issued_at ?? 0) < YOUNG_TOKEN_S) return null;
    return this.logIn();
  }

  /** The login itself was refused, or a new token was. */
  recordFailure(msg: string): void {
    this.sql.run("UPDATE deye_auth SET fails = fails + 1, fail_at = ?, fail_msg = ?", this.now(), msg.slice(0, 200));
  }

  /** An API call succeeded. Only that clears the record: a login that succeeds does not
   *  prove the credentials suit the API (a wrong region still issues tokens). */
  recordSuccess(): void {
    if (this.stored().fails) this.sql.run("UPDATE deye_auth SET fails = 0, fail_at = NULL, fail_msg = NULL");
  }

  private logIn(): Promise<string> {
    this.running ??= this.requestToken().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private async requestToken(): Promise<string> {
    const now = this.now(),
      { fails, msg: reason, holdUntil } = this.status();
    if (holdUntil != null && holdUntil > now) {
      throw new DeyeHold(
        `Deye login on hold ${holdUntil - now}s after ${fails} failed attempt(s): ${reason ?? "?"}`,
        holdUntil,
      );
    }
    const { appId, appSecret, email, password, companyId } = this.cfg;
    if (companyId != null && !/^\d+$/.test(companyId)) throw new Error("DEYE_COMPANY_ID must be numeric");
    try {
      const { accessToken, expiresIn } = v.parse(
        TokenAnswer,
        await this.transport.post(
          PATH,
          {
            appSecret,
            email,
            password: sha256Hex(password),
            ...(companyId != null && { companyId: Number(companyId) }),
          },
          { query: `?${new URLSearchParams({ appId }).toString()}` },
        ),
      );
      const token = accessToken.replace(/^Bearer\s+/i, "");
      this.sql.run(
        "UPDATE deye_auth SET token = ?, expires_at = ?, issued_at = ?",
        token,
        now + (expiresIn || TOKEN_TTL_S),
        now,
      );
      return token;
    } catch (error) {
      if (!(error instanceof DeyeRefusal)) throw error;
      const msg = error.reason || error.code || `HTTP ${error.status}`;
      this.recordFailure(msg);
      throw new DeyeHold(`Deye login failed: ${msg}`, this.status().holdUntil!);
    }
  }
}
