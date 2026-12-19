import type { DeviceSnapshot } from "../shared/deviceTypes";
import { isFrozenReading, isObservationTimeValid, observedAtOf } from "../shared/freeze";
import { addDays, siteHourStart } from "../shared/siteTime";
import { batteryConfigCached, batteryHealthCached } from "./batteryData";
import { gridVoltage, refreshPower } from "./buildingPower";
import { storeBuildingReading } from "./buildingTelemetry";
import { pointValue, stationDayEnergy, stationLatest } from "./deye";
import { collectDevices, snapshotStatement, storeTrends } from "./device";
import { DEVICE_RETENTION_DAYS, SAMPLES_RETENTION_DAYS, STALE_AFTER_S, stationDay, stationZone, type Env } from "./env";
import { rememberGap, retryGap } from "./gaps";
import { backfillRange, refreshMonthTotals, SELF_HEAL_MAX_DAYS } from "./historySync";
import { checkLastMonth } from "./monthCheck";
import { ensureSchema, requireBuildingStation } from "./schema";
import { settleYesterday } from "./settle";

const SOURCE_WINDOW_S = 5 * 60;
const MANUAL_POLL_GAP_S = 60;
const unixNow = () => Math.floor(Date.now() / 1000);

function observation(station: Awaited<ReturnType<typeof stationLatest>> | null, device: DeviceSnapshot | null, now: number) {
  const charge = (n?: number) => n != null && n >= 0 && n <= 100 ? n : undefined;
  const points = new Map(device?.dataList.map(({ key, value }) => [key, pointValue(value)]));
  const fromDevice = { genPower: points.get("TotalSolarPower"), usePower: points.get("TotalConsumptionPower"),
    gridPower: points.get("TotalGridPower"), battPower: points.get("BatteryPower"), soc: charge(points.get("SOC")) };
  const fromStation = station && { ...station, soc: charge(station.soc) };
  const voltage = gridVoltage(device?.dataList);
  const fields = Object.keys(fromDevice) as (keyof typeof fromDevice)[];
  const stationAt = fromStation && fields.some((key) => fromStation[key] != null) && isObservationTimeValid(fromStation.at, now)
    ? fromStation.at : null;
  const deviceAt = device && device.availability?.status !== "offline" && (voltage != null || fields.some((key) => fromDevice[key] != null))
    && isObservationTimeValid(device.collectionTime, now) ? device.collectionTime : null;
  const useDevice = deviceAt != null && (stationAt == null || deviceAt >= stationAt - SOURCE_WINDOW_S);
  const useStation = stationAt != null && (deviceAt == null || stationAt >= deviceAt - SOURCE_WINDOW_S);
  const gridV = useDevice ? voltage : null;
  let stationUsed = false, deviceUsed = gridV != null;
  const read = (key: keyof typeof fromDevice) => {
    const deviceValue = useDevice ? fromDevice[key] : undefined;
    if (deviceValue != null) { deviceUsed = true; return deviceValue; }
    const stationValue = useStation ? fromStation?.[key] : undefined;
    if (stationValue != null) { stationUsed = true; return stationValue; }
    return null;
  };
  const genPower = read("genPower"), usePower = read("usePower"), gridPower = read("gridPower"), battPower = read("battPower"), soc = read("soc");
  return { genPower, usePower, gridPower, battPower, gridV, soc: soc ?? 0, socKnown: soc != null,
    genTotal: useDevice ? points.get("TotalActiveProduction") ?? null : null,
    observedAt: observedAtOf([{ used: stationUsed, ts: stationAt }, { used: deviceUsed, ts: deviceAt }]) };
}

async function repairRecentHistory(env: Env, previous: number | null, sample: number, day: string, now: number) {
  const zone = stationZone(env);
  const earliest = addDays(day, 1 - SELF_HEAL_MAX_DAYS);
  const from = siteHourStart(earliest, 0, zone);
  if (previous != null && sample - previous > STALE_AFTER_S) {
    const gapDay = stationDay(env, previous);
    await backfillRange(env, gapDay > earliest ? gapDay : earliest, day, SELF_HEAL_MAX_DAYS)
      .catch((error) => console.warn("Gap backfill failed", error));
    await rememberGap(env.DB, Math.max(previous, from), sample, now);
    return;
  }
  await retryGap(env.DB, now, (start, end) => backfillRange(env, start, end, SELF_HEAL_MAX_DAYS), from, zone);
  await settleYesterday(env.DB, now, async (date) => !!(await backfillRange(env, date, date, SELF_HEAL_MAX_DAYS)).detail[0]?.totals, zone);
  await checkLastMonth(env.DB, now, async (month) => {
    const result = await refreshMonthTotals(env, month, true);
    return { wrote: result.changes.length, gaps: result.gaps.length };
  }, zone);
}

async function collect(env: Env) {
  const stationId = await requireBuildingStation(env);
  const start = unixNow();
  const day = stationDay(env, start);
  const [plant, inverter, energy, previous] = await Promise.all([
    stationLatest(env).then((data) => ({ data }), (error: unknown) => ({ error })),
    collectDevices(env, start).catch(() => ({ snapshot: null, reports: [] })),
    stationDayEnergy(env, day).catch(() => null),
    env.DB.prepare("SELECT MAX(ts) AS at FROM samples").first<{ at: number | null }>(),
  ]);
  const now = unixNow();
  const row = observation("data" in plant ? plant.data : null, inverter.snapshot, now);
  const db = env.DB;
  const device = inverter.snapshot;
  if ("error" in plant && row.observedAt == null) throw plant.error;

  const writes = [
    db.prepare("INSERT INTO meta (k,v) VALUES ('last_poll_ok',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").bind(String(now)),
    db.prepare("DELETE FROM meta WHERE k='last_poll_error'"),
  ];
  const reading = storeBuildingReading(db, stationId, row, now);
  if (reading) writes.push(reading);
  if (device) writes.push(snapshotStatement(db, device, now));

  if (row.observedAt == null || isFrozenReading(row.observedAt, now, STALE_AFTER_S).frozen) {
    writes.push(db.prepare("INSERT INTO meta (k,v) VALUES ('frozen_since',?) ON CONFLICT(k) DO NOTHING").bind(String(row.observedAt ?? now)));
    await db.batch(writes);
    return row.observedAt;
  }

  const sample = Math.floor(row.observedAt / 60) * 60;
  const sampleDay = stationDay(env, sample);
  const totals = day === stationDay(env, now) ? energy : null;
  const sampleTotals = day === sampleDay ? totals : null;
  writes.push(db.prepare(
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
    sampleTotals?.charge ?? null, sampleTotals?.discharge ?? null, row.genTotal, row.gridV));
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
  writes.push(db.prepare("DELETE FROM meta WHERE k='frozen_since'"));

  const zone = stationZone(env);
  const prune = await db.prepare("SELECT v FROM meta WHERE k='last_prune'").first<{ v: string }>();
  if (prune?.v !== day) writes.push(
    db.prepare("DELETE FROM samples WHERE ts < ?").bind(siteHourStart(addDays(day, -SAMPLES_RETENTION_DAYS), 0, zone)),
    db.prepare("DELETE FROM device_samples WHERE ts < ?").bind(siteHourStart(addDays(day, -DEVICE_RETENTION_DAYS), 0, zone)),
    db.prepare("INSERT INTO meta (k,v) VALUES ('last_prune',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").bind(day),
  );
  await db.batch(writes);
  await repairRecentHistory(env, previous?.at ?? null, sample, day, now).catch((error) => console.warn("History refresh failed", error));
  await refreshPower(db, zone, now, device).catch((error) => console.warn("Power summary failed", error));
  await storeTrends(db, inverter.reports, now).catch((error) => console.warn("Device history write failed", error));
  await batteryHealthCached(env, 60, true).catch((error) => console.warn("Battery health not updated", error));
  await batteryConfigCached(env, device?.sn ?? null);
  return row.observedAt;
}

async function recordFailure(env: Env, error: unknown) {
  const msg = (error instanceof Error ? error.message : String(error)).slice(0, 300);
  console.error("Telemetry collection failed", msg);
  await env.DB.prepare("INSERT INTO meta (k,v) VALUES ('last_poll_error',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v")
    .bind(JSON.stringify({ at: unixNow(), msg })).run().catch(() => {});
}

export async function scheduledPoll(env: Env) {
  try { await ensureSchema(env); await collect(env); }
  catch (error) { await recordFailure(env, error); }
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
