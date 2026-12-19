/* Periodic work that does not need every tick. Each tick runs at most one task, in
   turn, so a tick's cost stays bounded; every task decides from its own state whether
   it is due (they repeat hourly or less often, while the turn comes every 10 min). */
import { addDays, siteHourStart } from "../../shared/siteTime";
import { BATT_CONFIG_TTL_MS, BATT_HEALTH_TTL_MS, batteryHealthCached, refreshBatteryConfig } from "../batteryData";
import { stationDay, stationZone, type Env } from "../env";
import { retryGap } from "../gaps";
import { backfillRange, refreshMonthTotals, SELF_HEAL_MAX_DAYS } from "../historySync";
import { checkLastMonth } from "../monthCheck";
import { settleYesterday } from "../settle";
import type { TickState } from "./state";

export const TICK_S = 120;
type Imported = (days: string[]) => void;
type Task = (env: Env, state: TickState, now: number, sn: string | null, imported: Imported) => Promise<unknown>;

/** Backfill and report the days that received samples or totals. */
export async function importRange(env: Env, from: string, to: string, imported: Imported) {
  const result = await backfillRange(env, from, to, SELF_HEAL_MAX_DAYS);
  imported(result.detail.filter((d: { samplesInserted?: number; totals?: boolean }) => d.samplesInserted || d.totals).map((d: { day: string }) => d.day));
  return result;
}

const fresh = (state: TickState, key: string, ttlMs: number) => {
  const at = state.json<{ _at?: number }>(key)?._at;
  return at != null && Date.now() - at < ttlMs;
};

const TASKS: Task[] = [
  async (env, _state, now, _sn, imported) => {
    const zone = stationZone(env);
    const earliest = siteHourStart(addDays(stationDay(env, now), 1 - SELF_HEAL_MAX_DAYS), 0, zone);
    return retryGap(env.DB, now, (from, to) => importRange(env, from, to, imported), earliest, zone);
  },
  (env, _state, now, _sn, imported) => settleYesterday(env.DB, now,
    async (day) => !!(await importRange(env, day, day, imported)).detail[0]?.totals, stationZone(env)),
  (env, _state, now) => checkLastMonth(env.DB, now, async (month) => {
    const result = await refreshMonthTotals(env, month, true);
    return { wrote: result.changes.length, gaps: result.gaps.length };
  }, stationZone(env)),
  async (env, state) => { if (!fresh(state, "batt_health_60", BATT_HEALTH_TTL_MS)) await batteryHealthCached(env, 60, true); },
  async (env, state, _now, sn) => {
    if (sn && !fresh(state, "batt_config", BATT_CONFIG_TTL_MS)) await refreshBatteryConfig(env, sn, state.json("batt_config"));
  },
];

export async function upkeep(env: Env, state: TickState, now: number, sn: string | null, imported: Imported) {
  const task = TASKS[Math.floor(now / TICK_S) % TASKS.length];
  await task(env, state, now, sn, imported).catch((error) => console.warn("Upkeep task failed", error));
}
