import { describe, expect, it } from "vitest";
import { station, STATION } from "../../../../test/support/sql";
import { migrate, VERSION } from "./schema";

const tables = (sql: ReturnType<typeof station>) =>
  sql.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").map((r) => r.name);

describe("migrate", () => {
  it("creates the station's tables", () => {
    expect(tables(station())).toEqual(["alert_outbox", "alert_state", "auth", "daily", "device", "device_samples", "deye_auth", "deye_pauses",
      "grid_spans", "health", "jobs", "live_status", "pin_failures", "reading", "samples", "schema_version", "settings", "station"]);
  });

  it("upgrades the version before to the same tables and keeps its data", () => {
    const sql = station();
    sql.exec("ALTER TABLE deye_auth ADD COLUMN relay_until INTEGER NOT NULL DEFAULT 0; UPDATE deye_auth SET token = 'T'; UPDATE schema_version SET version = 7");
    migrate(sql, STATION, 2);
    expect(sql.one("SELECT version FROM schema_version")).toEqual({ version: VERSION });
    expect(sql.one("SELECT * FROM deye_auth")).toEqual({ ...station().one<object>("SELECT * FROM deye_auth"), token: "T" });
  });

  it("refuses storage too old to upgrade, and leaves it as it was", () => {
    const sql = station();
    sql.run("UPDATE schema_version SET version = 6");
    expect(() => migrate(sql, STATION, 2)).toThrow("Station storage of version 6 is too old to upgrade");
    expect(sql.one("SELECT version FROM schema_version")).toEqual({ version: 6 });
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
