import { describe, expect, it } from "vitest";
import { MIGRATIONS, migrate } from "../schema";
import { STATION, freshStation, memorySql } from "./helpers";

const TABLES = ["alert_outbox", "alert_state", "auth", "daily", "device", "device_samples", "deye_auth", "grid_spans",
  "health", "jobs", "reading", "samples", "schema_version", "settings", "station"];

describe("migrate", () => {
  it("creates all tables", () => {
    const sql = freshStation();
    const names = sql.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").map((r) => r.name);
    expect(names).toEqual(TABLES);
  });

  it("is idempotent", () => {
    const sql = freshStation();
    sql.run("UPDATE settings SET low_soc = 30");
    migrate(sql, STATION, 1_797_000_100);
    expect(sql.one<{ low_soc: number }>("SELECT low_soc FROM settings")?.low_soc).toBe(30);
  });

  it("records the number of migrations applied", () => {
    const sql = freshStation();
    expect(sql.one<{ version: number }>("SELECT version FROM schema_version")?.version).toBe(MIGRATIONS.length);
  });

  it("refuses storage that belongs to another station or zone", () => {
    const sql = memorySql();
    migrate(sql, STATION, 1);
    expect(() => migrate(sql, { id: "2", zone: STATION.zone }, 2)).toThrow(/station 1 in zone Europe\/Kyiv/);
    expect(() => migrate(sql, { id: "1", zone: "Europe/Warsaw" }, 2)).toThrow(/station 1 in zone Europe\/Kyiv/);
  });

  it("keeps single-row tables to one row", () => {
    const sql = freshStation();
    expect(() => sql.run("INSERT INTO settings (id, low_soc) VALUES (2, 30)")).toThrow();
  });
});
