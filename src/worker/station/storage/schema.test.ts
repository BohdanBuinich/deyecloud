import { describe, expect, it } from "vitest";
import { station, STATION } from "../../../../test/support/sql";
import { migrate, VERSION } from "./schema";

const tables = (sql: ReturnType<typeof station>) =>
  sql.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").map((r) => r.name);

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

  it.each([VERSION - 1, VERSION + 1])("refuses storage of version %i, and leaves it as it was", (version) => {
    const sql = station();
    sql.run("UPDATE schema_version SET version = ?", version);
    sql.run("DELETE FROM settings");
    expect(() => migrate(sql, STATION, 2)).toThrow(`Station storage is of version ${version}`);
    expect(sql.one("SELECT version FROM schema_version")).toEqual({ version });
    expect(sql.one("SELECT * FROM settings")).toBeNull();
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
