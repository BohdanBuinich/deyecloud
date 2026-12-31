import { describe, expect, it } from "vitest";
import { station, STATION } from "../../../../test/support/sql";
import { readLearned } from "../jobs/battery";
import { migrate, VERSION } from "./schema";

const tables = (sql: ReturnType<typeof station>) =>
  sql.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").map((r) => r.name);

/** Takes new storage back to version 8. */
const VERSION_8 = `ALTER TABLE device ADD COLUMN mid_v REAL; ALTER TABLE device ADD COLUMN config TEXT; ALTER TABLE device ADD COLUMN config_at INTEGER;
  DROP TABLE live_status; CREATE TABLE live_status (id INTEGER PRIMARY KEY CHECK (id = 1), status TEXT NOT NULL, built_at INTEGER NOT NULL)`;

describe("migrate", () => {
  it("creates the station's tables", () => {
    expect(tables(station())).toEqual([
      "alert_outbox",
      "alert_state",
      "auth",
      "daily",
      "device",
      "device_samples",
      "deye_auth",
      "deye_pauses",
      "grid_spans",
      "health",
      "jobs",
      "live_status",
      "pin_failures",
      "reading",
      "samples",
      "schema_version",
      "settings",
      "station",
    ]);
  });

  it("upgrades earlier versions to the same tables and keeps their data", () => {
    const sql = station();
    sql.exec(`ALTER TABLE deye_auth ADD COLUMN relay_until INTEGER NOT NULL DEFAULT 0; UPDATE deye_auth SET token = 'T';
      ${VERSION_8}; UPDATE schema_version SET version = 7`);
    migrate(sql, STATION, 2);
    expect(sql.one("SELECT version FROM schema_version")).toEqual({ version: VERSION });
    const columns = (of: typeof sql) =>
      tables(of).map((table) => [
        table,
        of
          .all<{ name: string }>(`SELECT name FROM pragma_table_info('${table}')`)
          .map((c) => c.name)
          .sort(),
      ]);
    expect(columns(sql)).toEqual(columns(station()));
    expect(sql.one("SELECT * FROM deye_auth")).toEqual({
      ...station().one<object>("SELECT * FROM deye_auth"),
      token: "T",
    });
  });

  it("keeps the measured battery for the forecast, and has it analysed at once", () => {
    const sql = station();
    sql.exec(`${VERSION_8}; UPDATE schema_version SET version = 8;
      INSERT INTO live_status (id, status, built_at) VALUES (1, '{"battery":{"capKwh":62}}', 1);
      INSERT INTO jobs (name, next_run, state) VALUES ('battery', 5000, '{"capKwh":62}'), ('batteryConfig', 5000, NULL), ('month', 5000, NULL)`);
    migrate(sql, STATION, 2);
    expect(sql.one("SELECT * FROM live_status")).toBeNull();
    expect(sql.all("SELECT name, next_run FROM jobs ORDER BY name")).toEqual([
      { name: "battery", next_run: 0 },
      { name: "month", next_run: 5000 },
    ]);
    expect(readLearned(sql)).toEqual({ health: { capKwh: 62 }, margin: null, chargeTimes: {} });
  });

  it("refuses storage too old to upgrade, and leaves it as it was", () => {
    const sql = station();
    sql.run("UPDATE schema_version SET version = 6");
    expect(() => migrate(sql, STATION, 2)).toThrow("Station storage of version 6 is too old to upgrade");
    expect(sql.one("SELECT version FROM schema_version")).toEqual({ version: 6 });
  });

  it("rejects a newer schema before writing any rows", () => {
    const sql = station();
    sql.run("UPDATE schema_version SET version = ?", VERSION + 1);
    sql.run("DELETE FROM settings");
    expect(() => migrate(sql, STATION, 2)).toThrow(/newer/);
    expect(sql.one("SELECT * FROM settings")).toBeNull();
  });

  it("rolls back an upgrade when the station identity is wrong", () => {
    const sql = station();
    sql.exec(`${VERSION_8}; UPDATE schema_version SET version = 8`);
    expect(() => migrate(sql, { ...STATION, id: "2" }, 2)).toThrow(/station 1/);
    expect(sql.one("SELECT version FROM schema_version")).toEqual({ version: 8 });
  });

  it("is idempotent", () => {
    const sql = station();
    sql.run("UPDATE settings SET low_soc = 30");
    migrate(sql, STATION, 1_797_000_100);
    expect(sql.one("SELECT low_soc FROM settings")).toEqual({ low_soc: 30 });
  });

  it("refuses storage of another station or zone", () => {
    const sql = station();
    expect(() => migrate(sql, { id: "2", zone: STATION.zone }, 2)).toThrow(/station 1 in zone Europe\/Kyiv/);
    expect(() => migrate(sql, { id: "1", zone: "Europe/Warsaw" }, 2)).toThrow(/station 1 in zone Europe\/Kyiv/);
  });

  it("keeps single-row tables to one row", () => {
    expect(() => station().run("INSERT INTO settings (id, low_soc) VALUES (2, 30)")).toThrow(/CHECK constraint failed/);
  });
});
