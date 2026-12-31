/* The station's tables. New storage is created with SCHEMA; storage of another version is refused
   and left as it is, so a change of SCHEMA needs a step that upgrades what is stored.
   `schema_version` holds the version, as Durable Object storage refuses PRAGMA user_version. */
import type { Sql } from "./sql";

const one = "id INTEGER PRIMARY KEY CHECK (id = 1)";

export const VERSION = 9;

const SCHEMA = `
  CREATE TABLE station (${one}, station_id TEXT NOT NULL, zone TEXT NOT NULL, created_at INTEGER NOT NULL);

  -- One row per reading, at its minute: power (W, battery + discharge / − charge), charge (%), highest grid phase voltage.
  CREATE TABLE samples (ts INTEGER PRIMARY KEY, gen_power REAL, use_power REAL, grid_power REAL,
    batt_power REAL, soc REAL, grid_v REAL);

  -- Station-local day: Deye's energy totals (kWh) and the minutes without mains, rolled up from grid_spans.
  CREATE TABLE daily (day TEXT PRIMARY KEY, gen REAL, use REAL, buy REAL, sell REAL, charge REAL,
    discharge REAL, outage_min INTEGER, known_min INTEGER);

  -- Stretches of known grid state (on = 1 mains present). Unknown time is the gaps between rows.
  CREATE TABLE grid_spans (start INTEGER PRIMARY KEY, end INTEGER NOT NULL, on_grid INTEGER NOT NULL);

  CREATE TABLE device_samples (sn TEXT NOT NULL, ts INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY (sn, ts));

  -- One row per inverter: the latest snapshot, battery channels seen carrying current.
  CREATE TABLE device (sn TEXT PRIMARY KEY, snapshot TEXT, snapshot_at INTEGER, channels TEXT NOT NULL DEFAULT '{}');

  CREATE TABLE reading (${one}, observed_at INTEGER NOT NULL, soc REAL, batt_power REAL, use_power REAL,
    grid_power REAL, grid_v REAL);

  -- The status pages are shown, rebuilt after every collection and by every new build; a connecting page reads this row.
  CREATE TABLE live_status (${one}, build TEXT NOT NULL, status TEXT NOT NULL);

  CREATE TABLE health (${one}, last_poll_ok INTEGER, last_error TEXT, last_error_at INTEGER, frozen_since INTEGER,
    last_trend_at INTEGER, inventory TEXT, inventory_at INTEGER, alarms TEXT, alarms_at INTEGER,
    energy_at INTEGER);

  CREATE TABLE jobs (name TEXT PRIMARY KEY, next_run INTEGER NOT NULL, state TEXT, last_run INTEGER, last_error TEXT);

  CREATE TABLE deye_auth (${one}, token TEXT, expires_at INTEGER, issued_at INTEGER, fails INTEGER NOT NULL DEFAULT 0,
    fail_at INTEGER, fail_msg TEXT);

  -- Deye paths left alone after failures, until when and why; path '*' stands for all of them.
  CREATE TABLE deye_pauses (path TEXT PRIMARY KEY, fails INTEGER NOT NULL, until INTEGER NOT NULL, reason TEXT NOT NULL);

  CREATE TABLE auth (${one}, epoch INTEGER NOT NULL DEFAULT 0);

  -- Wrong PINs, one row each; \`client\` is a keyed hash of the address, never the address.
  CREATE TABLE pin_failures (client TEXT NOT NULL, at INTEGER NOT NULL);
  CREATE INDEX pin_failures_client ON pin_failures (client, at);
  CREATE INDEX pin_failures_at ON pin_failures (at);

  -- cutoff_soc: the charge the inverter shuts down at, set by the operator when Deye does not say.
  CREATE TABLE settings (${one}, cap_kwh REAL, low_soc INTEGER NOT NULL DEFAULT 20, rate REAL, cutoff_soc INTEGER);

  -- ops: collection problems the operator was told about, as { kind: { since, alerted } }.
  CREATE TABLE alert_state (${one}, battery_low INTEGER, faults TEXT, ops TEXT);

  CREATE TABLE alert_outbox (event_id TEXT NOT NULL, chat_id TEXT NOT NULL, text TEXT NOT NULL,
    created_at INTEGER NOT NULL, next_attempt INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
    finished_at INTEGER, PRIMARY KEY (event_id, chat_id));
  CREATE INDEX alert_outbox_due ON alert_outbox (next_attempt) WHERE finished_at IS NULL;
`;

interface StationIdentity {
  id: string;
  zone: string;
}

export function migrate(sql: Sql, station: StationIdentity, now: number): void {
  sql.tx(() => {
    sql.exec(`CREATE TABLE IF NOT EXISTS schema_version (${one}, version INTEGER NOT NULL)`);
    const stored = sql.one<{ version: number }>("SELECT version FROM schema_version")?.version;
    if (stored == null) {
      sql.exec(SCHEMA);
      sql.run("INSERT INTO schema_version (id, version) VALUES (1, ?)", VERSION);
    } else if (stored !== VERSION) {
      throw new Error(`Station storage is of version ${stored}, and this build needs version ${VERSION}`);
    }
    sql.run(
      "INSERT INTO station (id, station_id, zone, created_at) VALUES (1, ?, ?, ?) ON CONFLICT(id) DO NOTHING",
      station.id,
      station.zone,
      now,
    );
    const identity = sql.one<{ station_id: string; zone: string }>("SELECT station_id, zone FROM station")!;
    if (identity.station_id !== station.id || identity.zone !== station.zone) {
      throw new Error(`Station storage belongs to station ${identity.station_id} in zone ${identity.zone}`);
    }
    for (const table of ["health", "auth", "settings", "alert_state", "deye_auth"]) {
      sql.run(`INSERT INTO ${table} (id) VALUES (1) ON CONFLICT(id) DO NOTHING`);
    }
  });
}
