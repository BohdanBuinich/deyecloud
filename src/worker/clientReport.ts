/* What browsers tell us about loading: time to first data, socket failures, mode changes,
   build mismatches and errors. Handled by the Worker itself, so a report costs no station
   request, and only logged, so it costs no storage. Anything not a short scalar is dropped.
   Each client may send a few reports a minute (Cloudflare's rate limiter, keyed by its
   address and never logged), so a flood cannot fill the day's log allowance. */
import * as v from "valibot";
import { REPORT_EVENTS, REPORT_TEXT } from "../shared/contract";
import { MINUTE_S } from "../shared/durations";
import { clientAddress } from "./clientAddress";

const MAX_BYTES = 8192,
  MAX_BUILD = 40;

const Name = v.pipe(v.string(), v.regex(/^[a-z][a-z0-9_]{0,23}$/));
const Scalar = v.union([
  v.pipe(v.number(), v.finite()),
  v.boolean(),
  v.pipe(
    v.string(),
    v.transform((text) => text.slice(0, REPORT_TEXT)),
  ),
]);
const Event = v.looseObject({ k: Name });
const Report = v.object({ build: v.fallback(v.nullable(v.string()), null), events: v.array(v.unknown()) });

/** An event's short scalar fields, or null for something that is not an event. */
function event(raw: unknown): Record<string, v.InferOutput<typeof Scalar>> | null {
  if (!v.is(Event, raw)) return null;
  return Object.fromEntries(
    Object.entries(raw).flatMap(([key, value]) => {
      const field = v.safeParse(Scalar, value);
      return field.success && v.is(Name, key) ? [[key, field.output]] : [];
    }),
  );
}

/** The part of Cloudflare's rate limiter binding used here. */
interface Limiter {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

const answer = (status: number, headers?: HeadersInit) => new Response(null, { status, headers });

async function readReport(request: Request) {
  const text = await request.text();
  if (text.length > MAX_BYTES) return "too large";
  try {
    return v.parse(Report, JSON.parse(text));
  } catch {
    return "malformed";
  }
}

export async function clientReport(
  request: Request,
  { limiter, log = console.log }: { limiter?: Limiter; log?: (line: string) => void } = {},
): Promise<Response> {
  if (request.method !== "POST") return answer(405, { Allow: "POST" });
  if (limiter && !(await limiter.limit({ key: clientAddress(request) })).success) {
    return answer(429, { "Retry-After": String(MINUTE_S) });
  }
  if (Number(request.headers.get("Content-Length") ?? 0) > MAX_BYTES) return answer(413);
  const report = await readReport(request);
  if (report === "too large") return answer(413);
  if (report === "malformed") return answer(400);
  const events = report.events
    .slice(0, REPORT_EVENTS)
    .map(event)
    .filter((e) => e != null);
  log(JSON.stringify({ client: { build: report.build?.slice(0, MAX_BUILD) ?? null, events } }));
  return answer(204, { "Cache-Control": "no-store" });
}
