/* Transport for the Worker API: JSON in and out, a 12 s cap on every request (on a
   weak signal a request can otherwise hang for minutes), one app-wide signal when the
   server stops accepting this browser's session, and the server's build handed to the
   updater so an outdated page reloads. */
import { BUILD_HEADER } from "../../shared/build";
import { checkBuild } from "../app/update";

export class ApiError extends Error {
  constructor(public status: number, public body: unknown = null) { super(`HTTP ${status}`); }
}

/** Dispatched on window when a data request comes back 401: the session is gone. */
export const SIGNED_OUT = "deye:signed-out";

const TIMEOUT_MS = 12_000;
const LOGIN = "/api/login";

// Bumped by every successful PIN login. A request started before it that comes back
// 401 carries the old session's answer, so it must not sign the new session out.
let authEpoch = 0;

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const epoch = authEpoch;
  const res = await fetch(path, { credentials: "same-origin", signal: AbortSignal.timeout(TIMEOUT_MS), ...init });
  checkBuild(res.headers.get(BUILD_HEADER));
  const body = await res.json().catch(() => null);
  if (path === LOGIN) {
    // A wrong PIN is an answer, not an error: the caller reads { ok: false, error }.
    if (res.ok && (body as { ok?: boolean } | null)?.ok) authEpoch++;
    return body as T;
  }
  if (res.status === 401 && epoch === authEpoch) window.dispatchEvent(new Event(SIGNED_OUT));
  if (!res.ok) throw new ApiError(res.status, body);
  return body as T;
}

export const get = <T>(path: string) => request<T>(path);

export const post = <T>(path: string, data?: unknown) => request<T>(path, {
  method: "POST",
  headers: data === undefined ? undefined : { "Content-Type": "application/json" },
  body: data === undefined ? undefined : JSON.stringify(data),
});

/** Seconds to wait that the server sent with a 429, or 0. */
export const retryAfterOf = (e: unknown): number => {
  const n = e instanceof ApiError ? Number((e.body as { retryAfter?: unknown } | null)?.retryAfter) : 0;
  return Number.isFinite(n) && n > 0 ? n : 0;
};
