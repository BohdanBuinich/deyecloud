import { batteryHealth, sohIdentity } from "../shared/battery";
import { deviceBatteryConfig } from "./deye";
import { stationZone, type Env } from "./env";

export const BATT_HEALTH_TTL_MS = 6 * 3600 * 1000;
export const BATT_CONFIG_TTL_MS = 24 * 3600 * 1000;
const HEALTH_STEP_S = 300;
export async function batteryHealthCached(env: Env, days = 60, persist = false): Promise<any> {
  const ck = `batt_health_${days}`;
  const cached = (await env.DB.prepare("SELECT v FROM meta WHERE k=?").bind(ck).first()) as { v: string } | null;
  if (cached) { try { const cc = JSON.parse(cached.v); if (Date.now() - cc._at < BATT_HEALTH_TTL_MS) return cc.data; } catch {} }
  const from = Math.floor(Date.now() / 1000) - days * 86400;
  // The model works on 5-minute readings: take the first sample of each 5 minutes,
  // which also bounds the rows a 60-day window brings into the Worker.
  const { results } = await env.DB.prepare(`SELECT MIN(ts) AS ts, batt_power AS p, soc FROM samples WHERE ts >= ?
    GROUP BY ts / ${HEALTH_STEP_S} ORDER BY ts`).bind(from).all();
  const pts = (results as any[]).map((r) => ({ ts: Number(r.ts), p: Number(r.p) || 0, soc: r.soc == null ? null : Number(r.soc) }));
  // rated Ah from the latest device snapshot; nominal V measured at mid-SOC
  // Rating and voltage must describe the SAME inverter (multi-inverter sites
  // capture every SN into device_samples): scope both to the snapshot's sn and
  // fail closed (no SOH) when that identity is missing.
  let ratedAh: number | null = null, nominalV: number | null = null, sn: string | null = null;
  try {
    const dc = (await env.DB.prepare("SELECT v FROM meta WHERE k='device_cache'").first()) as { v: string } | null;
    const snap = dc ? JSON.parse(dc.v).data : null;
    const list = snap?.dataList || [];
    sn = snap && snap.sn ? String(snap.sn) : null;
    const ah = Number((list.find((x: any) => x.key === "BatteryRatedCapacity") || {}).value);
    if (Number.isFinite(ah) && ah > 0) ratedAh = ah;
    if (sn) {
      const v = (await env.DB.prepare(
        `SELECT AVG(CAST(json_extract(b.value,'$.value') AS REAL)) v FROM device_samples, json_each(device_samples.data) AS b
         WHERE device_samples.sn = ? AND ts >= ? AND json_extract(b.value,'$.key') IN ('BatteryVoltage','BMSVoltage')
           AND EXISTS (SELECT 1 FROM json_each(device_samples.data) s WHERE json_extract(s.value,'$.key') IN ('BMSSOC','SOC')
                       AND CAST(json_extract(s.value,'$.value') AS REAL) BETWEEN 40 AND 60)`
      ).bind(sn, Math.floor(Date.now() / 1000) - 30 * 86400).first()) as { v: number | null } | null;
      if (v && v.v && v.v > 10) nominalV = Math.round(v.v * 10) / 10;
    }
  } catch (e) { console.warn("battery rating lookup skipped", (e as Error).message); }
  const ratedKwh = ratedAh && nominalV ? Math.round((ratedAh * nominalV) / 100) / 10 : null;
  // samples.soc/batt_power come from the FIRST inverter's live points when present
  // and from the station aggregate otherwise (and from backfill). On a multi-
  // inverter site those describe different things (one pack vs. the sum), so a
  // per-pack SOH would be fiction: measure capacity, but refuse the SOH claim.
  // Identity comes from PERSISTED topology (every SN that ever carried battery
  // current, learned by captureTelemetry), never from the requested window: a
  // per-pack SOH needs exactly one known SN and it must be the one we rated.
  const known = (((await env.DB.prepare("SELECT k FROM meta WHERE k LIKE 'batt_chan_seen_%'").all()).results || []) as { k: string }[])
    .map((r) => r.k.slice("batt_chan_seen_".length));
  const id = sohIdentity(sn, known);
  const h = batteryHealth(pts, id.ok ? ratedKwh : null, days, stationZone(env));
  const data = h ? { ...h, soh: id.ok ? h.soh : null, ambiguous: !id.ok, identity: id.ok ? "ok" : id.reason, inverters: known.length, ratedAh, nominalV, sn, lastEstimateDay: h.trend.length ? h.trend[h.trend.length - 1].day : null } : null;
  if (persist) await env.DB.prepare("INSERT INTO meta (k,v) VALUES (?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").bind(ck, JSON.stringify({ _at: Date.now(), data })).run();
  return data;
}

type BatteryConfig = { shutdown: number | null; low: number | null };

// Battery settings from the inverter (cut-off SOC), asked for at most once a day. A
// refusal is remembered too: some inverters never expose them.
export async function refreshBatteryConfig(env: Env, sn: string, cached: { data?: BatteryConfig | null } | null): Promise<void> {
  let data = cached?.data ?? null;
  try { data = await deviceBatteryConfig(env, sn); }
  catch (e) { console.warn("battery config unavailable", (e as Error).message); }
  await env.DB.prepare("INSERT INTO meta (k,v) VALUES ('batt_config',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v")
    .bind(JSON.stringify({ _at: Date.now(), data })).run();
}
