/* Reading a Deye response. Deye sends HTTP 200 for many refusals, and its own codes also
   with other statuses, so the body decides; the status counts only when the body has no
   code of Deye's. */
import { DeyeRefusal, DeyeUnavailable } from "./errors";
import { text } from "./values";

export type Answer = Record<string, unknown>;

/** Deye's own result codes: seven digits, 1000000 for success. */
const DEYE_CODE = /^\d{7}$/;

const headerToken = (value: string | null) =>
  value
    ? value
        .replace(/[^A-Za-z0-9 ._-]/g, "")
        .trim()
        .slice(0, 40)
    : "";

/** What answered instead of the API: a CDN's or a proxy's page. */
function notJson(res: Response, path: string, body: string, overLimit: boolean): DeyeUnavailable {
  const via = ["server", "x-cache", "x-amz-cf-pop"]
    .map((name) => headerToken(res.headers.get(name)))
    .filter(Boolean)
    .join(" · ");
  const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(body)?.[1];
  const detail = (title ?? body.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim().slice(0, 120) || "(empty body)";
  return new DeyeUnavailable(path, `HTTP ${res.status} non-JSON${via ? ` (${via})` : ""}`, { detail, overLimit });
}

/** The successful answer, or a throw that says why there is none. */
export async function readAnswer(res: Response, path: string): Promise<Answer> {
  const body = await res.text(),
    overLimit = res.status === 429;
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    throw notJson(res, path, body, overLimit);
  }
  const answer = json != null && typeof json === "object" && !Array.isArray(json) ? (json as Answer) : {};
  const code = text(answer.code),
    reason = text(answer.msg);
  if (overLimit || (res.status >= 500 && !DEYE_CODE.test(code))) {
    throw new DeyeUnavailable(path, `HTTP ${res.status}${reason ? `: ${reason.slice(0, 80)}` : ""}`, {
      overLimit,
      retryAfter: Number(res.headers.get("retry-after")) || undefined,
    });
  }
  if (!res.ok || answer.success !== true) throw new DeyeRefusal(path, code, reason, res.status);
  return answer;
}

/** "auth token not found" and "auth invalid token". Other 2101… codes are about the call:
 *  a wrong parameter, a missing device, no permission. */
const TOKEN_CODES = new Set(["2101017", "2101019"]);

/** Whether a refusal is about the token: Deye says so, or a bare HTTP 401 suggests it. */
export function tokenDoubt({ code, reason, status }: DeyeRefusal): "rejected" | "suspect" | null {
  if (TOKEN_CODES.has(code) || /token/i.test(reason)) return "rejected";
  return status === 401 && !DEYE_CODE.test(code) ? "suspect" : null;
}
