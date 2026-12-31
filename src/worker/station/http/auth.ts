/* Signing the operator in and out. */
import { Hono, type Context } from "hono";
import * as v from "valibot";
import { API } from "../../../shared/api";
import type { LoginResult } from "../../../shared/contract";
import { clientAddress } from "../../clientAddress";
import { hmacHex, sameSecret } from "../../crypto";
import { operatorSecrets, type OperatorSecrets } from "../config";
import type { ApiContext, ApiEnv } from "./context";
import { clearFailures, recordFailure, waitFor } from "./pinGuard";
import { endSession, revokeSessions, startSession } from "./session";
import { json } from "./validate";

/** A stable, unreadable name for a client's address: the PIN guard never stores addresses. */
const clientKey = (c: Context, { SESSION_SECRET }: OperatorSecrets) =>
  hmacHex(SESSION_SECRET, `pin-guard|${clientAddress(c.req.raw)}`).slice(0, 20);

export function authRoutes({ sql, env, now, operator }: ApiContext) {
  return new Hono<ApiEnv>()
    .post(API.login, json(v.object({ pin: v.string() })), async (c) => {
      const secrets = operatorSecrets(env);
      if (!secrets) return c.json({ ok: false, error: "operator_not_configured" } satisfies LoginResult, 503);
      const at = now(),
        client = clientKey(c, secrets);
      const wait = waitFor(sql, client, at);
      if (wait > 0) {
        c.header("Retry-After", String(wait));
        return c.json({ ok: false, error: "rate_limited", retryAfter: wait } satisfies LoginResult, 429);
      }
      if (!sameSecret(c.req.valid("json").pin, secrets.APP_PIN)) {
        return c.json(
          { ok: false, error: "invalid_pin", retryAfter: recordFailure(sql, client, at) } satisfies LoginResult,
          401,
        );
      }
      clearFailures(sql, client);
      await startSession(c, sql, secrets, at);
      return c.json({ ok: true } satisfies LoginResult);
    })

    .post(API.logoutAll, operator, (c) => {
      const epoch = revokeSessions(sql);
      endSession(c);
      return c.json({ ok: true, epoch });
    });
}
