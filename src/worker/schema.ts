import { buildingStationId } from "./buildingAccess";
import { ensureBuildingDatabase } from "./buildingTelemetry";
import { stationZone, type Env } from "./env";

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT)`,
  `CREATE TABLE IF NOT EXISTS samples (ts INTEGER PRIMARY KEY, gen_power REAL, use_power REAL, grid_power REAL, batt_power REAL, soc REAL, gen_today REAL, use_today REAL, buy_today REAL, sell_today REAL, charge_today REAL, discharge_today REAL, gen_total REAL, grid_v REAL)`,
  `CREATE TABLE IF NOT EXISTS daily (day TEXT PRIMARY KEY, gen REAL, use REAL, buy REAL, sell REAL, charge REAL, discharge REAL, peak_power REAL, peak_ts INTEGER, outage_min REAL, known_min REAL)`,
  `CREATE TABLE IF NOT EXISTS device_samples (sn TEXT, ts INTEGER, data TEXT, PRIMARY KEY (sn, ts))`,
  `CREATE TABLE IF NOT EXISTS telegram_alert_delivery (
    event_id TEXT NOT NULL, chat_id TEXT NOT NULL, message TEXT NOT NULL, created_at INTEGER NOT NULL,
    next_attempt INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, finished_at INTEGER,
    PRIMARY KEY (event_id, chat_id)
  )`,
  `CREATE INDEX IF NOT EXISTS telegram_alert_due ON telegram_alert_delivery (next_attempt) WHERE finished_at IS NULL`,
  `CREATE INDEX IF NOT EXISTS telegram_alert_created ON telegram_alert_delivery (created_at)`,
];
// Widen tables created before the long-term redesign (idempotent — a duplicate
// column just throws and is ignored, so first-run-with-new-SCHEMA is a no-op too).
const MIGRATE = [
  `ALTER TABLE samples ADD COLUMN buy_today REAL`,
  `ALTER TABLE samples ADD COLUMN sell_today REAL`,
  `ALTER TABLE samples ADD COLUMN charge_today REAL`,
  `ALTER TABLE samples ADD COLUMN discharge_today REAL`,
  `ALTER TABLE samples ADD COLUMN gen_total REAL`,
  `ALTER TABLE daily ADD COLUMN peak_power REAL`,
  `ALTER TABLE daily ADD COLUMN peak_ts INTEGER`,
  `ALTER TABLE samples ADD COLUMN grid_v REAL`,      // highest grid phase voltage: exact outage detection
  `ALTER TABLE daily ADD COLUMN outage_min REAL`,    // minutes without mains that day
  `ALTER TABLE daily ADD COLUMN known_min REAL`,     // minutes the outage figure covers
];
const SCHEMA_V = 6;
const ready = new WeakSet<D1Database>();

export async function ensureSchema(env: Env): Promise<void> {
  if (ready.has(env.DB)) return;
  await migrate(env.DB);
  ready.add(env.DB);
}

async function migrate(db: D1Database) {
  await db.prepare(`CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT)`).run();
  const v = await db.prepare("SELECT v FROM meta WHERE k='schema_v'").first<{ v: string }>();
  if (!v || Number(v.v) < SCHEMA_V) {
    for (const stmt of SCHEMA) await db.prepare(stmt).run();
    // Swallow only "duplicate column" (already migrated); rethrow anything else so
    // a transient D1 error can't mark the migration done with columns missing.
    for (const stmt of MIGRATE) {
      try { await db.prepare(stmt).run(); }
      catch (e) { if (!(e instanceof Error) || !/duplicate column/i.test(e.message)) throw e; }
    }
    await db.prepare("INSERT INTO meta (k,v) VALUES ('schema_v',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").bind(String(SCHEMA_V)).run();
  }
}

export async function requireBuildingStation(env: Env): Promise<string> {
  const station = buildingStationId(env);
  if (!station) throw new Error("DEYE_STATION_ID must be a positive integer");
  await ensureBuildingDatabase(env.DB, station, stationZone(env));
  return station;
}
