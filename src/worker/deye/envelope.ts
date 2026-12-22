/* A Deye answer: a JSON object that says whether the call succeeded. Deye sends HTTP 200
   for many failures, so the object decides, not the status. */

export type Envelope = Record<string, unknown>;

/** Deye or a proxy answered with something other than JSON. `detail` stays out of public errors. */
export class DeyeNonJsonError extends Error {
  constructor(message: string, readonly detail: string) { super(message); this.name = "DeyeNonJsonError"; }
}

/** Deye answered that it will not do what was asked. */
export class DeyeRefusal extends Error {
  constructor(path: string, reason: string) { super(`Deye ${path} refused: ${reason.slice(0, 80)}`); this.name = "DeyeRefusal"; }
}

/** A JSON object, or an empty one for anything else. */
export const object = (value: unknown): Record<string, unknown> =>
  value != null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};

/** A string or number as text; anything else is "". */
export const text = (value: unknown): string => (typeof value === "string" ? value : typeof value === "number" ? String(value) : "");

const headerToken = (value: string | null) => (value ? value.replace(/[^A-Za-z0-9 ._-]/g, "").trim().slice(0, 40) : "");

function nonJson(res: Response, path: string, body: string): DeyeNonJsonError {
  const via = ["server", "x-cache", "x-amz-cf-pop"].map((name) => headerToken(res.headers.get(name))).filter(Boolean).join(" · ");
  const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(body)?.[1];
  const detail = (title ?? body.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim().slice(0, 120) || "(empty body)";
  return new DeyeNonJsonError(`Deye ${path} HTTP ${res.status} non-JSON${via ? ` (${via})` : ""}`, detail);
}

/** Reads an answer. An HTTP error is a failure whatever its body says, and keeps its status. */
export async function readEnvelope(res: Response, path: string): Promise<Envelope> {
  const body = await res.text();
  let json: unknown;
  try { json = JSON.parse(body); } catch { throw nonJson(res, path, body); }
  return res.ok ? object(json) : { ...object(json), success: false, status: res.status };
}

/** Why an answer is not a success, or null when it is. */
export function refusal({ success, code, msg, status }: Envelope): string | null {
  if (success === true) return null;
  return [text(code), text(msg)].filter(Boolean).join(" ") || (status == null ? "no success flag" : `HTTP ${text(status)}`);
}

/** Deye's code for a call this account may not make: an answer, not a bad token. */
const NO_PERMISSION = "2101042";

/** What an answer says about the token: "bad" in so many words, "suspect" for a bare HTTP
 *  401/403. Rate limits and server errors say nothing: a new login would not help and
 *  would count against the account. */
export function tokenVerdict(envelope: Envelope): "bad" | "suspect" | "fine" {
  const code = text(envelope.code);
  if (envelope.success !== true && code !== NO_PERMISSION
    && (code === "1006" || code === "2002" || code.startsWith("2101") || /token/i.test(text(envelope.msg)))) return "bad";
  return envelope.status === 401 || envelope.status === 403 ? "suspect" : "fine";
}
