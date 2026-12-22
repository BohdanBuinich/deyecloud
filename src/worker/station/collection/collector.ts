/* One collection cycle, run by the alarm every minute:
   re-arm → read Deye when a new reading is due → store → rebuild grid state → note a gap → due jobs → alerts → push.
   Alerts see every cycle, failed collections included, so a stopped collection is noticed.
   Each step after the re-arm may fail without stopping the next minute. */
import type { PollResult } from "../../../shared/contract";
import { READING_EVERY_S, STALE_AFTER_S } from "../../../shared/freshness";
import { dayAt } from "../../../shared/siteTime";
import type { Deye } from "../../deye/client";
import { errorText } from "../../errorText";
import type { TelegramCall } from "../../telegram/api";
import { gridNominal, type StationEnv } from "../config";
import { readDevice } from "../device/snapshot";
import { replayGrid } from "../grid/spans";
import { refreshMonth } from "../history/month";
import { refillDays } from "../history/refill";
import { runDueJobs } from "../jobs";
import { noteGap } from "../jobs/gap";
import { queueAlerts } from "../monitor/alerts";
import { deliverAlerts, recipients } from "../monitor/outbox";
import { problems, readFacts } from "../monitor/problems";
import { readSettings } from "../settings";
import type { Sql } from "../storage/sql";
import { fetchReading } from "./fetch";
import { applyReading, readReading, type Applied } from "./store";

/** How often the station checks whether there is something to do. */
const CYCLE_S = 60;
/** A reading reaches Deye Cloud up to a minute after its own time (measured in December 2026).
    Asking sooner than this mostly finds the reading before it. */
const ARRIVES_AFTER_S = 15;

/** What a collection tells open pages. */
export interface LiveOut {
  /** New samples were stored; pages hold today up to `previousTs`. */
  collected(now: number, previousTs: number | null): void;
  /** Stored history of today changed. */
  dayChanged(now: number): void;
}

export interface CollectorDeps {
  sql: Sql;
  env: StationEnv;
  zone: string;
  now(): number;
  deye: Deye;
  live: LiveOut;
  telegram: TelegramCall | null;
}

/** What a cycle found: no reading due yet, a new sample, the one already stored, a reading too old to store, or nothing. */
export type Outcome = "waiting" | "stored" | "same" | "frozen" | "failed";

function outcomeOf(applied: Applied | null): Outcome {
  if (!applied) return "failed";
  if (applied.sampleTs == null) return "frozen";
  return applied.sampleTs === applied.previousTs ? "same" : "stored";
}

export class Collector {
  private manualAt = -Infinity;

  constructor(private readonly deps: CollectorDeps) {}

  /** The alarm's cycle. `rearm` schedules the next alarm, in unix seconds. */
  async run(rearm: (at: number) => void): Promise<Outcome> {
    const { live } = this.deps;
    const now = this.deps.now();
    rearm(now + CYCLE_S);
    const due = this.readingDue(now);
    const applied = due ? await this.collect(now) : null;
    const todayChanged = await this.runJobs(now).catch((error: unknown) => { console.warn("Jobs failed", errorText(error)); return false; });
    await this.alert(now, due && !applied).catch((error: unknown) => console.warn("Alerts failed", errorText(error)));
    if (todayChanged) live.dayChanged(now);
    else if (applied?.sampleTs != null) live.collected(now, applied.previousTs);
    return due ? outcomeOf(applied) : "waiting";
  }

  /** Whether Deye can have a newer reading than the stored one. */
  private readingDue(now: number): boolean {
    const at = readReading(this.deps.sql)?.observedAt;
    return at == null || now - at >= READING_EVERY_S + ARRIVES_AFTER_S;
  }

  /** The operator's "poll now": one collection and push, at most once a minute. */
  async collectNow(): Promise<PollResult> {
    const now = this.deps.now();
    const retryAfter = this.manualAt + CYCLE_S - now;
    if (retryAfter > 0) return { ok: false, retryAfter };
    this.manualAt = now;
    const applied = await this.collect(now);
    if (applied?.sampleTs != null) this.deps.live.collected(now, applied.previousTs);
    return { ok: true, observedAt: applied?.observedAt ?? null };
  }

  /** Reads Deye and stores the result. Null when Deye gave nothing usable (recorded in `health`). */
  private async collect(now: number): Promise<Applied | null> {
    const { sql, deye, zone, env } = this.deps;
    try {
      const applied = applyReading(sql, await fetchReading({ deye, sql, now, zone, nominal: gridNominal(env) }), now);
      const { sampleTs, previousTs } = applied;
      if (sampleTs != null) {
        replayGrid(sql, Math.min(sampleTs, previousTs ?? sampleTs), now, zone);
        if (previousTs != null && sampleTs - previousTs > STALE_AFTER_S) noteGap(sql, previousTs, sampleTs, now);
      }
      return applied;
    } catch (error) {
      console.warn("Collection failed", errorText(error));
      sql.run("UPDATE health SET last_error = ?, last_error_at = ?", errorText(error), now);
      return null;
    }
  }

  /** Runs due jobs; true when one of them changed today's stored history. */
  private async runJobs(now: number): Promise<boolean> {
    const { sql, deye, zone } = this.deps;
    const today = dayAt(now, zone);
    let todayChanged = false;
    await runDueJobs({
      sql, deye, now, zone, sn: readDevice(sql, now)?.sn ?? null,
      history: {
        async refillDays(from, to) {
          const report = await refillDays(sql, deye, from, to, zone, now);
          todayChanged ||= report.days.includes(today);
          return report;
        },
        refreshMonth: (month) => refreshMonth(sql, deye, month, today, { write: true }),
      },
    });
    return todayChanged;
  }

  private async alert(now: number, failed: boolean): Promise<void> {
    const { sql, env, telegram, deye } = this.deps;
    const to = recipients(env.TELEGRAM_ALERT_USER_IDS);
    if (!telegram || !to.length) return;
    queueAlerts(sql, {
      reading: failed ? null : readReading(sql),
      activeAlarms: readDevice(sql, now)?.alarms?.active,
      pollStartedAt: now,
      problems: problems(readFacts(sql, deye.login.status()), now),
      lowSoc: readSettings(sql).lowSoc,
    }, to, now);
    await deliverAlerts(sql, telegram, to, now);
  }
}
