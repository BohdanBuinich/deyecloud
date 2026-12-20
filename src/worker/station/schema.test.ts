import { describe, expect, it } from "vitest";
import { memorySql, station, STATION } from "../../../test/support/sql";
import { migrate, MIGRATIONS } from "./schema";

const tables = (sql: ReturnType<typeof station>) =>
  sql.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").map((r) => r.name);

describe("migrate", () => {
  it("creates the station's tables", () => {
    expect(tables(station())).toEqual(["alert_outbox", "alert_state", "auth", "daily", "device", "device_samples", "deye_auth",
      "grid_spans", "health", "jobs", "live_status", "pin_guard", "reading", "samples", "schema_version", "settings", "station"]);
  });

  it("drops columns nothing reads", () => {
    const sql = station();
    const columns = (t: string) => sql.all<{ name: string }>(`SELECT name FROM pragma_table_info('${t}')`).map((c) => c.name);
    expect(columns("auth")).toEqual(["id", "epoch"]);
    expect(columns("health")).not.toContain("energy");
  });

  it("upgrades storage of the first version and keeps its data", () => {
    const sql = memorySql();
    sql.exec("CREATE TABLE schema_version (id INTEGER PRIMARY KEY CHECK (id = 1), version INTEGER NOT NULL)");
    sql.exec(MIGRATIONS[0]);
    sql.run("INSERT INTO schema_version (id, version) VALUES (1, 1)");
    sql.run("INSERT INTO station (id, station_id, zone, created_at) VALUES (1, '1', 'Europe/Kyiv', 1)");
    sql.run("INSERT INTO settings (id, low_soc) VALUES (1, 30)");
    sql.run("INSERT INTO auth (id, epoch, pin_fails, pin_next) VALUES (1, 4, 2, 0)");
    migrate(sql, STATION, 2);
    expect(sql.one("SELECT version FROM schema_version")).toEqual({ version: MIGRATIONS.length });
    expect(sql.one("SELECT low_soc FROM settings")).toEqual({ low_soc: 30 });
    expect(sql.one("SELECT * FROM auth")).toEqual({ id: 1, epoch: 4 });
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
