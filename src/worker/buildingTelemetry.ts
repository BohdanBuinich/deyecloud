import type { BuildingReading } from "../lib/buildingStatus";
import { isObservationTimeValid } from "../lib/freeze";

const keyFor = (stationId: string) => `building_reading:${stationId}`;

const scopes = new WeakMap<D1Database, string>();

export async function ensureBuildingDatabase(db: D1Database, stationId: string, zone: string): Promise<void> {
  const scope = `${stationId}:${zone}`;
  if (scopes.get(db) === scope) return;
  let row = await db.prepare("SELECT v FROM meta WHERE k='building_database'").first<{ v: string }>();
  if (!row) {
    await db.prepare(`INSERT INTO meta (k,v) SELECT 'building_database', ?
      WHERE NOT EXISTS (SELECT 1 FROM samples) AND NOT EXISTS (SELECT 1 FROM daily)
        AND NOT EXISTS (SELECT 1 FROM device_samples) AND NOT EXISTS (SELECT 1 FROM forecast_log)
      ON CONFLICT(k) DO NOTHING`).bind(scope).run();
    row = await db.prepare("SELECT v FROM meta WHERE k='building_database'").first<{ v: string }>();
  }
  if (row?.v !== scope) throw new Error("Building D1 must be dedicated to the configured Deye station and time zone");
  scopes.set(db, scope);
}

export function storeBuildingReading(db: D1Database, stationId: string, reading: BuildingReading, now: number): D1PreparedStatement | null {
  const { observedAt, soc, socKnown, battPower, usePower } = reading;
  if (!isObservationTimeValid(observedAt, now)) return null;
  const value = JSON.stringify({ observedAt, soc, socKnown, battPower, usePower });
  return db.prepare(`INSERT INTO meta (k,v) VALUES (?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v
    WHERE CASE WHEN json_valid(meta.v) THEN COALESCE(json_extract(meta.v, '$.observedAt'), 0) ELSE 0 END <= ?`)
    .bind(keyFor(stationId), value, observedAt);
}

export async function readBuildingReading(db: D1Database, stationId: string): Promise<BuildingReading | null> {
  const row = await db.prepare("SELECT v FROM meta WHERE k=?").bind(keyFor(stationId)).first<{ v: string }>();
  try {
    const reading = row && JSON.parse(row.v) as BuildingReading | null;
    if (reading == null || typeof reading.observedAt !== "number") return null;
    return reading;
  } catch { return null; }
}
