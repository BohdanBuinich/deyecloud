import { loginStatus } from "./deyeHttp";
import { STALE_AFTER_S, type Env } from "./env";

export async function readHealth(env: Env) {
  const now = Math.floor(Date.now() / 1000);
  const [sample, daily, meta, login] = await Promise.all([
    env.DB.prepare("SELECT MAX(ts) AS at FROM samples").first<{ at: number | null }>(),
    env.DB.prepare("SELECT MAX(day) AS day FROM daily").first<{ day: string | null }>(),
    env.DB.prepare("SELECT k,v FROM meta WHERE k IN ('last_poll_ok','frozen_since','last_poll_error','last_telemetry')").all<{ k: string; v: string }>(),
    loginStatus(env).catch(() => null),
  ]);
  const metadata = new Map(meta.results.map((row) => [row.k, row.v]));
  const lastSample = sample?.at ?? null;
  const lastPollOk = Number(metadata.get("last_poll_ok")) || null;
  const lastActivity = Math.max(lastSample ?? 0, lastPollOk ?? 0);
  const ok = lastActivity > 0 && now - lastActivity <= STALE_AFTER_S;
  let lastPollError: { at: number; msg: string } | null = null;
  const stored = metadata.get("last_poll_error");
  try { if (stored) lastPollError = JSON.parse(stored); } catch { /* Ignore corrupt diagnostics. */ }
  return {
    ok, serverTime: new Date(now * 1000).toISOString(), staleAfterSeconds: STALE_AFTER_S,
    lastPollOk, lastPollError,
    inverterFrozenSince: Number(metadata.get("frozen_since")) || null,
    deyeLogin: login && { fails: login.fails, lastError: login.msg, holdUntil: login.holdUntil },
    samples: { lastTs: lastSample, ageMinutes: lastSample == null ? null : Math.floor((now - lastSample) / 60) },
    daily: { lastDay: daily?.day ?? null },
    deviceSamples: { lastTs: Number(metadata.get("last_telemetry")) || null },
  };
}
