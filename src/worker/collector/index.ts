/* The collector: one tick reads Deye, stores the reading and refreshes the building
   summary. A tick reads its meta state in one query and recent samples in another,
   writes in one batch, and leaves periodic work to `upkeep`, one task per tick.
   Manual operator polls run the same tick. */
import { isFrozenReading } from "../../shared/freeze";
import type { Sample } from "../../shared/power";
import { addDays, dayAt, dayBounds, siteHourStart, type SiteTimeZone } from "../../shared/siteTime";
import { dayWindows, POWER_KEY, powerStatement, refreshOutages, SAMPLE_COLS, summarizePower, touchedDays, type BuildingPower } from "../buildingPower";
import { storeBuildingReading } from "../buildingTelemetry";
import { stationDayEnergy, stationLatest } from "../deye";
import { collectDevices, snapshotStatement, trendStatements } from "../device";
import { DEVICE_RETENTION_DAYS, SAMPLES_RETENTION_DAYS, STALE_AFTER_S, stationDay, stationZone, type Env } from "../env";
import { rememberGap } from "../gaps";
import { historyRevisionStatement, SELF_HEAL_MAX_DAYS } from "../historySync";
import { ensureSchema, requireBuildingStation } from "../schema";
import { loadSettings } from "../settings";
import { deliverTelegramAlerts, queueTelegramAlerts, telegramAlertRecipients, type AlertObservation } from "../telegramAlerts";
import { observation, type Observation } from "./observe";
import { outageStatement } from "./outage";
import { TickState } from "./state";
import { importRange, upkeep } from "./upkeep";

const MANUAL_POLL_GAP_S = 60;
/** Recent samples behind the summary while the previous summary is current. */
const RECENT_WINDOW_S = 2 * 3600;
const unixNow = () => Math.floor(Date.now() / 1000);
const upsertMeta = (db: D1Database, k: string, v: string) =>
  db.prepare("INSERT INTO meta (k,v) VALUES (?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").bind(k, v);

/** Samples for the summary: the last two hours, or the last three days when the stored
 *  summary is missing or older than an hour (the collector was down). */
async function recentSamples(db: D1Database, prev: BuildingPower | null, now: number, zone: SiteTimeZone) {
  const from = prev && now - prev.at <= 3600 ? now - RECENT_WINDOW_S : dayBounds(addDays(dayAt(now, zone), -2), zone)[0];
  const { results } = await db.prepare(`SELECT ${SAMPLE_COLS} FROM samples WHERE ts >= ? ORDER BY ts`).bind(from).all<Sample>();
  return results;
}

/** `samples` with the stored row at `row.ts`, merged the way the sample upsert merges. */
function withSample(samples: Sample[], row: Sample): Sample[] {
  const old = samples.find((s) => s.ts === row.ts);
  const merged: Sample = old ? {
    ts: row.ts, use_power: row.use_power ?? old.use_power, grid_power: row.grid_power ?? old.grid_power,
    batt_power: row.batt_power ?? old.batt_power, soc: row.soc ?? old.soc, grid_v: row.grid_v ?? old.grid_v,
  } : row;
  return [...samples.filter((s) => s.ts !== row.ts), merged].sort((a, b) => a.ts - b.ts);
}

function sampleStatements(db: D1Database, row: Observation, sample: number, day: string, sampleDay: string,
  totals: Awaited<ReturnType<typeof stationDayEnergy>> | null): D1PreparedStatement[] {
  const sampleTotals = day === sampleDay ? totals : null;
  const writes = [db.prepare(
    `INSERT INTO samples (ts, gen_power, use_power, grid_power, batt_power, soc, gen_today, use_today, buy_today, sell_today, charge_today, discharge_today, gen_total, grid_v)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)
     ON CONFLICT(ts) DO UPDATE SET gen_power=COALESCE(excluded.gen_power,samples.gen_power), use_power=COALESCE(excluded.use_power,samples.use_power),
       grid_power=COALESCE(excluded.grid_power,samples.grid_power), batt_power=COALESCE(excluded.batt_power,samples.batt_power), soc=COALESCE(excluded.soc,samples.soc),
       gen_today=COALESCE(excluded.gen_today,samples.gen_today), use_today=COALESCE(excluded.use_today,samples.use_today), buy_today=COALESCE(excluded.buy_today,samples.buy_today),
       sell_today=COALESCE(excluded.sell_today,samples.sell_today), charge_today=COALESCE(excluded.charge_today,samples.charge_today),
       discharge_today=COALESCE(excluded.discharge_today,samples.discharge_today), gen_total=COALESCE(excluded.gen_total,samples.gen_total),
       grid_v=COALESCE(excluded.grid_v,samples.grid_v)`
  ).bind(sample, row.genPower, row.usePower, row.gridPower, row.battPower, row.socKnown ? row.soc : null,
    sampleTotals?.gen ?? null, sampleTotals?.use ?? null, sampleTotals?.buy ?? null, sampleTotals?.sell ?? null,
    sampleTotals?.charge ?? null, sampleTotals?.discharge ?? null, row.genTotal, row.gridV)];
  if (totals) writes.push(db.prepare(
    `INSERT INTO daily (day,gen,use,buy,sell,charge,discharge,peak_power,peak_ts) VALUES (?,?,?,?,?,?,?,?,?)
     ON CONFLICT(day) DO UPDATE SET gen=COALESCE(excluded.gen,daily.gen), use=COALESCE(excluded.use,daily.use),
       buy=COALESCE(excluded.buy,daily.buy), sell=COALESCE(excluded.sell,daily.sell), charge=COALESCE(excluded.charge,daily.charge),
       discharge=COALESCE(excluded.discharge,daily.discharge),
       peak_power=CASE WHEN excluded.peak_power>COALESCE(daily.peak_power,-1) THEN excluded.peak_power ELSE daily.peak_power END,
       peak_ts=CASE WHEN excluded.peak_power>COALESCE(daily.peak_power,-1) THEN excluded.peak_ts ELSE daily.peak_ts END`
  ).bind(day, totals.gen, totals.use, totals.buy, totals.sell, totals.charge, totals.discharge,
    sampleDay === day ? row.genPower : null, sampleDay === day && row.genPower != null ? sample : null));
  if (sampleDay !== day && row.genPower != null) writes.push(
    db.prepare("UPDATE daily SET peak_power=?, peak_ts=? WHERE day=? AND ?>COALESCE(peak_power,-1)").bind(row.genPower, sample, sampleDay, row.genPower),
  );
  return writes;
}

/** After stored history changed (an import, a purge): outage minutes of those days and
 *  the summary over three days. `keepSince: false` drops the stored start of the current
 *  state, which may rest on removed samples. Without `alarms`, the stored fault state stays. */
export async function refreshSummary(env: Env, now: number, o: { days: string[]; keepSince: boolean; alarms?: { level: number }[] }) {
  const zone = stationZone(env);
  await refreshOutages(env.DB, o.days, zone, now);
  const samples = await recentSamples(env.DB, null, now, zone);
  const row = await env.DB.prepare("SELECT v FROM meta WHERE k=?").bind(POWER_KEY).first<{ v: string }>();
  let stored: BuildingPower | null = null;
  try { stored = row ? JSON.parse(row.v) : null; } catch { /* Recomputed below. */ }
  const power = summarizePower(samples, o.keepSince ? stored : null, now, o.alarms ?? []);
  await powerStatement(env.DB, o.alarms ? power : { ...power, fault: stored?.fault ?? false, alerts: stored?.alerts ?? 0 }).run();
}

async function collect(env: Env, onObservation?: (observation: AlertObservation) => Promise<void>) {
  const stationId = await requireBuildingStation(env);
  const db = env.DB, zone = stationZone(env);
  const start = unixNow();
  const day = stationDay(env, start);
  const state = await TickState.load(db);
  const channels = (sn: string) => state.channels(sn);
  const [plant, inverter, energy] = await Promise.all([
    stationLatest(env).then((data) => ({ data }), (error: unknown) => ({ error })),
    collectDevices(env, start, state.number("last_telemetry"), channels).catch(() => ({ snapshot: null, reports: [] })),
    stationDayEnergy(env, day).catch(() => null),
  ]);
  const now = unixNow();
  const row = observation("data" in plant ? plant.data : null, inverter.snapshot, now);
  const device = inverter.snapshot;
  if ("error" in plant && row.observedAt == null) throw plant.error;

  const writes = [upsertMeta(db, "last_poll_ok", String(now)), db.prepare("DELETE FROM meta WHERE k='last_poll_error'")];
  const reading = storeBuildingReading(db, stationId, row, now);
  if (reading) writes.push(reading);
  if (device) writes.push(snapshotStatement(db, device, now));
  const store = async () => {
    await db.batch(writes);
    await onObservation?.({ reading: row, activeAlarms: device?.alarms?.active, pollStartedAt: start });
  };

  if (row.observedAt == null || isFrozenReading(row.observedAt, now, STALE_AFTER_S).frozen) {
    writes.push(db.prepare("INSERT INTO meta (k,v) VALUES ('frozen_since',?) ON CONFLICT(k) DO NOTHING").bind(String(row.observedAt ?? now)));
    await store();
    return row.observedAt;
  }

  const sample = Math.floor(row.observedAt / 60) * 60;
  const sampleDay = stationDay(env, sample);
  writes.push(...sampleStatements(db, row, sample, day, sampleDay, day === stationDay(env, now) ? energy : null));
  writes.push(db.prepare("DELETE FROM meta WHERE k='frozen_since'"));
  if (state.raw("last_prune") !== day) writes.push(
    db.prepare("DELETE FROM samples WHERE ts < ?").bind(siteHourStart(addDays(day, -SAMPLES_RETENTION_DAYS), 0, zone)),
    db.prepare("DELETE FROM device_samples WHERE ts < ?").bind(siteHourStart(addDays(day, -DEVICE_RETENTION_DAYS), 0, zone)),
    upsertMeta(db, "last_prune", day),
  );
  writes.push(...trendStatements(db, inverter.reports, now, channels));

  // The summary and the outage minutes include the sample this batch writes.
  const prevPower = state.json<BuildingPower>(POWER_KEY);
  const recent = await recentSamples(db, prevPower, now, zone);
  const previous = recent.length ? recent[recent.length - 1].ts
    : (await db.prepare("SELECT MAX(ts) AS at FROM samples").first<{ at: number | null }>())?.at ?? null;
  const merged = withSample(recent, { ts: sample, use_power: row.usePower, grid_power: row.gridPower,
    batt_power: row.battPower, soc: row.socKnown ? row.soc : null, grid_v: row.gridV });
  const alarms = device?.alarms?.active ?? [];
  writes.push(powerStatement(db, summarizePower(merged, prevPower, now, alarms)));
  let days = [...touchedDays(previous, sample, zone), day];
  if (!state.raw("outage_backfill")) {
    const { results } = await db.prepare("SELECT day FROM daily").all<{ day: string }>();
    days = [...days, ...results.map((r) => r.day)];
    writes.push(db.prepare("INSERT INTO meta (k,v) VALUES ('outage_backfill','1') ON CONFLICT(k) DO NOTHING"));
  }
  writes.push(outageStatement(db, dayWindows(days, zone), now));
  // A reading older than the newest stored one lands inside the day a page holds.
  if (previous != null && sample < previous) writes.push(historyRevisionStatement(db));
  await store();

  const imported = new Set<string>();
  const onImport = (list: string[]) => list.forEach((d) => imported.add(d));
  if (previous != null && sample - previous > STALE_AFTER_S) {
    const earliest = addDays(day, 1 - SELF_HEAL_MAX_DAYS);
    const gapDay = stationDay(env, previous);
    await importRange(env, gapDay > earliest ? gapDay : earliest, day, onImport).catch((error) => console.warn("Gap backfill failed", error));
    await rememberGap(db, Math.max(previous, siteHourStart(earliest, 0, zone)), sample, now);
  } else {
    await upkeep(env, state, now, device?.sn ?? null, onImport);
  }
  if (imported.size) await refreshSummary(env, now, { days: [...imported], keepSince: true, alarms })
    .catch((error) => console.warn("Imported history refresh failed", error));
  return row.observedAt;
}

async function recordFailure(env: Env, error: unknown) {
  const msg = (error instanceof Error ? error.message : String(error)).slice(0, 300);
  console.error("Telemetry collection failed", msg);
  await env.DB.prepare("INSERT INTO meta (k,v) VALUES ('last_poll_error',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v")
    .bind(JSON.stringify({ at: unixNow(), msg })).run().catch(() => {});
}

export async function scheduledPoll(env: Env) {
  const token = env.TELEGRAM_BUILDING_BOT_TOKEN;
  const recipients = telegramAlertRecipients(env.TELEGRAM_ALERT_USER_IDS);
  try {
    await ensureSchema(env);
    const notify = token && recipients.length ? async (observation: AlertObservation) => {
      try {
        const { lowSoc } = await loadSettings(env.DB);
        await queueTelegramAlerts(env.DB, observation, lowSoc, recipients, unixNow());
      } catch {
        console.warn("Telegram alert evaluation failed");
      }
    } : undefined;
    await collect(env, notify).catch((error: unknown) => recordFailure(env, error));
    if (token && recipients.length) {
      await deliverTelegramAlerts(env.DB, token, recipients, unixNow()).catch(() => console.warn("Telegram alert delivery failed"));
    }
  } catch (error) {
    await recordFailure(env, error);
  }
}

export async function manualPoll(env: Env) {
  const now = unixNow();
  const claim = await env.DB.prepare(
    "INSERT INTO meta (k,v) VALUES ('manual_poll',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v WHERE CAST(meta.v AS INTEGER) <= ? RETURNING v",
  ).bind(String(now), now - MANUAL_POLL_GAP_S).first();
  if (!claim) {
    const last = await env.DB.prepare("SELECT CAST(v AS INTEGER) AS at FROM meta WHERE k='manual_poll'").first<{ at: number }>();
    return { ok: false as const, retryAfter: Math.max(1, (last?.at ?? now) + MANUAL_POLL_GAP_S - now) };
  }
  try { return { ok: true as const, observedAt: await collect(env), retryAfter: MANUAL_POLL_GAP_S }; }
  catch (error) { await recordFailure(env, error); throw error; }
}
