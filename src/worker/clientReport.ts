/* What browsers tell us about loading: time to first data, socket failures, mode changes,
   build mismatches and errors. Handled by the Worker itself, so a report costs no station
   request, and only logged, so it costs no storage. Anything not a short scalar is dropped. */

export const CLIENT_REPORT_PATH = "/api/_client";

const MAX_BYTES = 8192, MAX_EVENTS = 20, MAX_TEXT = 120, NAME = /^[a-z][a-z0-9_]{0,23}$/;

type Scalar = string | number | boolean;

function event(raw: unknown): Record<string, Scalar> | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const k = (raw as { k?: unknown }).k;
  if (typeof k !== "string" || !NAME.test(k)) return null;
  const out: Record<string, Scalar> = {};
  for (const [key, v] of Object.entries(raw)) {
    if (!NAME.test(key) && key !== "k" && key !== "t") continue;
    if (typeof v === "number" && Number.isFinite(v)) out[key] = v;
    else if (typeof v === "boolean") out[key] = v;
    else if (typeof v === "string") out[key] = v.slice(0, MAX_TEXT);
  }
  return out;
}

export async function clientReport(request: Request, log: (line: string) => void = console.log): Promise<Response> {
  if (request.method !== "POST") return new Response(null, { status: 405, headers: { Allow: "POST" } });
  const text = await request.text();
  if (text.length > MAX_BYTES) return new Response(null, { status: 413 });
  let body: unknown;
  try { body = JSON.parse(text); } catch { return new Response(null, { status: 400 }); }
  const { build, events } = (body && typeof body === "object" ? body : {}) as { build?: unknown; events?: unknown };
  if (!Array.isArray(events)) return new Response(null, { status: 400 });
  const kept = events.slice(0, MAX_EVENTS).map(event).filter((e) => e != null);
  log(JSON.stringify({ client: { build: typeof build === "string" ? build.slice(0, 40) : null, events: kept } }));
  return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
}
