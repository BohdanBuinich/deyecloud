/* The station's tables, created by ordered migrations. `schema_version` counts the
   migrations applied (Durable Object storage refuses PRAGMA user_version); a new
   migration is appended, never edited. */
import type { Sql } from "./sql";

const one = "id INTEGER PRIMARY KEY CHECK (id = 1)";

export const MIGRATIONS: string[] = [
  `
  CREATE TABLE station (${one}, station_id TEXT NOT NULL, zone TEXT NOT NULL, created_at INTEGER NOT NULL);

  -- One row a minute: power (W, battery + discharge / − charge), charge (%), highest grid phase voltage.
  CREATE TABLE samples (ts INTEGER PRIMARY KEY, gen_power REAL, use_power REAL, grid_power REAL,
    batt_power REAL, soc REAL, grid_v REAL);

  -- Station-local day: Deye's energy totals (kWh) and the minutes without mains, rolled up from grid_spans.
  CREATE TABLE daily (day TEXT PRIMARY KEY, gen REAL, use REAL, buy REAL, sell REAL, charge REAL,
    discharge REAL, outage_min INTEGER, known_min INTEGER);

  -- Stretches of known grid state (on = 1 mains present). Unknown time is the gaps between rows.
  CREATE TABLE grid_spans (start INTEGER PRIMARY KEY, end INTEGER NOT NULL, on_grid INTEGER NOT NULL);

  CREATE TABLE device_samples (sn TEXT NOT NULL, ts INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY (sn, ts));

  -- One row per inverter: the latest snapshot, battery channels seen carrying current, battery settings.
  CREATE TABLE device (sn TEXT PRIMARY KEY, snapshot TEXT, snapshot_at INTEGER, channels TEXT NOT NULL DEFAULT '{}',
    config TEXT, config_at INTEGER);

  CREATE TABLE reading (${one}, observed_at INTEGER NOT NULL, soc REAL, batt_power REAL, use_power REAL,
    grid_power REAL, grid_v REAL);

  CREATE TABLE health (${one}, last_poll_ok INTEGER, last_error TEXT, last_error_at INTEGER, frozen_since INTEGER,
    last_trend_at INTEGER, inventory TEXT, inventory_at INTEGER, alarms TEXT, alarms_at INTEGER,
    energy TEXT, energy_at INTEGER);

  CREATE TABLE jobs (name TEXT PRIMARY KEY, next_run INTEGER NOT NULL, state TEXT, last_run INTEGER, last_error TEXT);

  CREATE TABLE deye_auth (${one}, token TEXT, expires_at INTEGER, issued_at INTEGER, fails INTEGER NOT NULL DEFAULT 0,
    fail_at INTEGER, fail_msg TEXT);

  CREATE TABLE auth (${one}, epoch INTEGER NOT NULL DEFAULT 0, pin_fails INTEGER NOT NULL DEFAULT 0,
    pin_next INTEGER NOT NULL DEFAULT 0);

  CREATE TABLE settings (${one}, cap_kwh REAL, low_soc INTEGER NOT NULL DEFAULT 20, rate REAL);

  CREATE TABLE alert_state (${one}, battery_at INTEGER, battery_low INTEGER, faults TEXT);

  CREATE TABLE alert_outbox (event_id TEXT NOT NULL, chat_id TEXT NOT NULL, text TEXT NOT NULL,
    created_at INTEGER NOT NULL, next_attempt INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
    finished_at INTEGER, PRIMARY KEY (event_id, chat_id));
  CREATE INDEX alert_outbox_due ON alert_outbox (next_attempt) WHERE finished_at IS NULL;
  `,
  `
  -- The status pages are shown, rebuilt after every collection; a connecting page reads this row.
  CREATE TABLE live_status (${one}, status TEXT NOT NULL, built_at INTEGER NOT NULL);

  -- Wrong PINs per client; \`client\` is a keyed hash of the address, never the address.
  CREATE TABLE pin_guard (client TEXT PRIMARY KEY, fails INTEGER NOT NULL, next_at INTEGER NOT NULL, last_at INTEGER NOT NULL);
  `,
  `
  -- Collection problems the operator was told about: { kind: { since, alerted } }.
  ALTER TABLE alert_state ADD COLUMN ops TEXT;
  `,
  `
  -- The charge the inverter shuts down at, set by the operator when Deye does not say.
  ALTER TABLE settings ADD COLUMN cutoff_soc INTEGER;
  `,
  `
  -- The battery voltage at mid charge, kept as inverter reports arrive (it rates the pack in kWh).
  -- Learned once here from the last 30 days of stored history.
  ALTER TABLE device ADD COLUMN mid_v REAL;
  UPDATE device SET mid_v = (
    SELECT ROUND(AVG(CAST(json_extract(b.value, '$.value') AS REAL)), 2)
    FROM device_samples AS d, json_each(d.data) AS b
    WHERE d.sn = device.sn AND d.ts >= unixepoch() - 30 * 86400
      AND json_extract(b.value, '$.key') IN ('BatteryVoltage', 'BMSVoltage') AND CAST(json_extract(b.value, '$.value') AS REAL) > 10
      AND EXISTS (SELECT 1 FROM json_each(d.data) AS s WHERE json_extract(s.value, '$.key') IN ('BMSSOC', 'SOC')
        AND CAST(json_extract(s.value, '$.value') AS REAL) BETWEEN 40 AND 60));
  `,
  `
  -- Wrong PINs, one row each; \`client\` is a keyed hash of the address, never the address.
  DROP TABLE pin_guard;
  CREATE TABLE pin_failures (client TEXT NOT NULL, at INTEGER NOT NULL);
  CREATE INDEX pin_failures_client ON pin_failures (client, at);
  CREATE INDEX pin_failures_at ON pin_failures (at);

  -- Columns nothing reads.
  ALTER TABLE auth DROP COLUMN pin_fails;
  ALTER TABLE auth DROP COLUMN pin_next;
  ALTER TABLE health DROP COLUMN energy;
  ALTER TABLE alert_state DROP COLUMN battery_at;

  -- The kept status has the previous release's shape; the next collection builds it again.
  DELETE FROM live_status;
  -- So does the battery analysis; the job runs again at the next collection.
  DELETE FROM jobs WHERE name = 'battery';
  `,
  `
  -- Deye paths left alone after failures, until when and why; path '*' stands for all of them.
  CREATE TABLE deye_pauses (path TEXT PRIMARY KEY, fails INTEGER NOT NULL, until INTEGER NOT NULL, reason TEXT NOT NULL);

  -- Until when requests go through the relay.
  ALTER TABLE deye_auth ADD COLUMN relay_until INTEGER NOT NULL DEFAULT 0;
  `,
];

export interface StationIdentity { id: string; zone: string }

export function migrate(sql: Sql, station: StationIdentity, now: number): void {
  sql.tx(() => {
    sql.exec(`CREATE TABLE IF NOT EXISTS schema_version (${one}, version INTEGER NOT NULL)`);
    const applied = sql.one<{ version: number }>("SELECT version FROM schema_version")?.version ?? 0;
    for (let i = applied; i < MIGRATIONS.length; i++) sql.exec(MIGRATIONS[i]);
    if (applied < MIGRATIONS.length) {
      sql.run("INSERT INTO schema_version (id, version) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET version = excluded.version", MIGRATIONS.length);
    }
    sql.run("INSERT INTO station (id, station_id, zone, created_at) VALUES (1, ?, ?, ?) ON CONFLICT(id) DO NOTHING",
      station.id, station.zone, now);
    for (const table of ["health", "auth", "settings", "alert_state", "deye_auth"]) {
      sql.run(`INSERT INTO ${table} (id) VALUES (1) ON CONFLICT(id) DO NOTHING`);
    }
  });
  const stored = sql.one<{ station_id: string; zone: string }>("SELECT station_id, zone FROM station")!;
  if (stored.station_id !== station.id || stored.zone !== station.zone) {
    throw new Error(`Station storage belongs to station ${stored.station_id} in zone ${stored.zone}`);
  }
}
