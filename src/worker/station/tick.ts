/* One collection cycle, run by the alarm every minute:
   re-arm → read Deye → store → rebuild grid state → note a gap → due jobs → alerts → push.
   Alerts see every tick, failed collections included, so a stopped collection is noticed.
   Each step after the re-arm may fail without stopping the next minute. */
import { dayAt } from "../../shared/siteTime";
import type { Deye } from "../deye/client";
import type { TelegramCall } from "../telegram/api";
import { applyReading, fetchReading, readReading, type Applied } from "./collect";
import { gridNominal, type StationEnv } from "./config";
import { STALE_AFTER_S } from "../../shared/freshness";
import { POLL_S } from "./constants";
import { readDevice } from "./device";
import { replayGrid } from "./grid";
import { importDays, refreshMonth } from "./history";
import { deliverAlerts, queueAlerts, recipients } from "./monitor/alerts";
import { problems, readFacts } from "./monitor/problems";
import { noteGap, runDueJobs, type JobContext } from "./jobs";
import { readSettings } from "./settings";
import type { Sql } from "./sql";

/** What a collection tells open pages. */
export interface LiveOut {
  /** New samples were stored; pages hold today up to `previousTs`. */
  collected(now: number, previousTs: number | null): void;
  /** Stored history of today changed. */
  dayChanged(now: number): void;
}

export interface TickDeps {
  sql: Sql;
  env: StationEnv;
  zone: string;
  now(): number;
  deye: Deye;
  live: LiveOut;
  telegram: TelegramCall | null;
  /** Schedules the next alarm, in unix seconds. */
  rearm(at: number): void;
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error)).slice(0, 300);

/** Reads Deye and stores the result. Returns null when Deye gave nothing usable (recorded in `health`). */
async function collect(deps: TickDeps, now: number): Promise<Applied | null> {
  const { sql, deye, zone, env } = deps;
  try {
    const applied = applyReading(sql, await fetchReading(deye, sql, now, zone, gridNominal(env)), now, zone);
    if (applied.sampleTs != null) {
      replayGrid(sql, Math.min(applied.sampleTs, applied.previousTs ?? applied.sampleTs), now, zone);
      if (applied.previousTs != null && applied.sampleTs - applied.previousTs > STALE_AFTER_S) noteGap(sql, applied.previousTs, applied.sampleTs, now);
    }
    return applied;
  } catch (error) {
    console.warn("Collection failed", message(error));
    sql.run("UPDATE health SET last_error = ?, last_error_at = ?", message(error), now);
    return null;
  }
}

/** Runs due jobs; true when one of them changed today's stored history. */
async function jobs(deps: TickDeps, now: number): Promise<boolean> {
  const { sql, deye, zone } = deps;
  const today = dayAt(now, zone);
  let todayChanged = false;
  const ctx: JobContext = {
    sql, deye, now, zone, sn: readDevice(sql, now)?.sn ?? null,
    history: {
      async importDays(from, to) {
        const out = await importDays(sql, deye, from, to, zone, now);
        if (out.days.includes(today)) todayChanged = true;
        return out;
      },
      async refreshMonth(ym) {
        const out = await refreshMonth(sql, deye, ym, true, today);
        return { wrote: out.changes.length, gaps: out.gaps.length };
      },
    },
  };
  await runDueJobs(ctx);
  return todayChanged;
}

async function alerts(deps: TickDeps, now: number, applied: Applied | null) {
  const { sql, env, telegram, deye } = deps;
  const to = recipients(env.TELEGRAM_ALERT_USER_IDS);
  if (!telegram || !to.length) return;
  queueAlerts(sql, {
    reading: applied ? readReading(sql) : null,
    activeAlarms: readDevice(sql, now)?.alarms?.active,
    pollStartedAt: now,
    problems: problems(readFacts(sql, deye.loginStatus()), now),
    lowSoc: readSettings(sql).lowSoc,
  }, to, now);
  await deliverAlerts(sql, telegram, to, now);
}

/** What a collection found: a new sample, the one already stored, a reading too old to store, or nothing. */
export type Outcome = "stored" | "same" | "frozen" | "failed";

const outcomeOf = (a: Applied | null): Outcome =>
  a == null ? "failed" : a.frozen ? "frozen" : a.sampleTs === a.previousTs ? "same" : "stored";

export async function runTick(deps: TickDeps): Promise<{ outcome: Outcome }> {
  const now = Math.floor(deps.now());
  deps.rearm(now + POLL_S);
  const applied = await collect(deps, now);
  const todayChanged = await jobs(deps, now).catch((error) => { console.warn("Jobs failed", message(error)); return false; });
  await alerts(deps, now, applied).catch((error) => console.warn("Alerts failed", message(error)));
  if (todayChanged) deps.live.dayChanged(now);
  else if (applied?.sampleTs != null) deps.live.collected(now, applied.previousTs);
  return { outcome: outcomeOf(applied) };
}

const lastManual = new WeakMap<Sql, number>();

/** The operator's "poll now": one collection and push, at most once a minute per station. */
export async function collectNow(deps: Omit<TickDeps, "rearm">): Promise<{ ok: true; observedAt: number | null } | { ok: false; retryAfter: number }> {
  const now = Math.floor(deps.now());
  const last = lastManual.get(deps.sql);
  if (last != null && now - last < POLL_S) return { ok: false, retryAfter: POLL_S - (now - last) };
  lastManual.set(deps.sql, now);
  const applied = await collect({ ...deps, rearm: () => {} }, now);
  if (applied?.sampleTs != null) deps.live.collected(now, applied.previousTs);
  return { ok: true, observedAt: applied?.observation.observedAt ?? null };
}
