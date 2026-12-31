/* The station's API as the scripts call it. */

import { API } from "../src/shared/api.ts";

/** Signs the operator in; returns the session cookie. */
export async function signIn(origin: URL, pin: string, send: typeof fetch = fetch): Promise<string> {
  const res = await send(new URL(API.login, origin), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ pin }),
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
  });
  const cookie = res.headers.get("Set-Cookie")?.split(";")[0];
  if (!res.ok || !cookie) throw new Error(`Operator sign-in failed (HTTP ${res.status}).`);
  return cookie;
}
