import { describe, expect, it } from "vitest";
import { station as freshStation } from "../../../../test/support/sql";
import { dayBounds } from "../../../shared/siteTime";
import { dayGrid } from "../grid/spans";
import { TABLES } from "../../../shared/contract/backup";
import { exportRows, importRows } from "./transfer";

const ZONE = "Europe/Kyiv";
const NOW = Math.floor(Date.parse("2026-12-10T12:00:00+02:00") / 1000);
const [DAY_START] = dayBounds("2026-12-10", ZONE);
const sample = (ts: number, v: number | null = 230) => ({
  ts,
  gen_power: 0,
  use_power: 500,
  grid_power: 500,
  batt_power: -50,
  soc: 80,
  grid_v: v,
});

describe("export and import", () => {
  it("round-trips every table", () => {
    const a = freshStation();
    importRows(a, "samples", [sample(DAY_START), sample(DAY_START + 60, 0)], ZONE, NOW);
    importRows(
      a,
      "daily",
      [
        {
          day: "2026-01-05",
          gen: 0,
          use: 30,
          buy: 20,
          sell: 0,
          charge: 5,
          discharge: 4,
          outage_min: 120,
          known_min: 1440,
        },
      ],
      ZONE,
      NOW,
    );
    importRows(a, "device_samples", [{ sn: "SN1", ts: DAY_START, data: "[]" }], ZONE, NOW);
    importRows(a, "settings", [{ cap_kwh: 15, low_soc: 25, cutoff_soc: 12, rate: 4.3 }], ZONE, NOW);
    importRows(a, "channels", [{ sn: "SN1", channels: { 1: DAY_START } }], ZONE, NOW);
    const b = freshStation();
    for (const table of TABLES) importRows(b, table, [...exportRows(a, table)], ZONE, NOW);
    for (const table of TABLES) {
      expect([...exportRows(b, table)]).toEqual([...exportRows(a, table)]);
    }
    expect([...exportRows(b, "settings")]).toEqual([{ cap_kwh: 15, low_soc: 25, cutoff_soc: 12, rate: 4.3 }]);
    expect([...exportRows(b, "daily")]).toContainEqual(
      expect.objectContaining({ day: "2026-01-05", outage_min: 120, known_min: 1440 }),
    );
  });

  it("rejects damaged JSON inside an inverter history row", () => {
    const sql = freshStation();
    for (const data of ["[", "null", '["invalid"]']) {
      expect(() => importRows(sql, "device_samples", [{ sn: "SN1", ts: NOW, data }], ZONE, NOW)).toThrow(/measurement/);
    }
    expect([...exportRows(sql, "device_samples")]).toEqual([]);
  });

  it("keeps samples already stored", () => {
    const sql = freshStation();
    importRows(sql, "samples", [sample(DAY_START)], ZONE, NOW);
    const out = importRows(sql, "samples", [{ ...sample(DAY_START), use_power: 1 }, sample(DAY_START + 60)], ZONE, NOW);
    expect(out).toBe(1);
    expect(sql.one("SELECT use_power FROM samples WHERE ts = ?", DAY_START)).toEqual({ use_power: 500 });
  });

  it("fills fields a stored sample lacks and rebuilds grid state from it", () => {
    const sql = freshStation();
    // Deye's history frames carry no grid voltage; the old database had it.
    importRows(sql, "samples", [{ ...sample(DAY_START), grid_v: null, grid_power: 0, batt_power: 0 }], ZONE, NOW);
    const out = importRows(sql, "samples", [sample(DAY_START), sample(DAY_START + 60)], ZONE, NOW);
    expect(out).toBe(2);
    expect(sql.one("SELECT grid_v, grid_power FROM samples WHERE ts = ?", DAY_START)).toEqual({
      grid_v: 230,
      grid_power: 0,
    });
    expect(importRows(sql, "samples", [sample(DAY_START)], ZONE, NOW)).toBe(0);
  });

  it("rebuilds grid state from imported samples", () => {
    const sql = freshStation();
    importRows(
      sql,
      "samples",
      [sample(DAY_START), sample(DAY_START + 60, 0), sample(DAY_START + 120)],
      ZONE,
      DAY_START + 150,
    );
    expect(dayGrid(sql, "2026-12-10", ZONE)).toEqual([
      { from: DAY_START, to: DAY_START + 60, on: true },
      { from: DAY_START + 60, to: DAY_START + 120, on: false },
      { from: DAY_START + 120, to: DAY_START + 150, on: true },
    ]);
  });

  it("refuses a malformed row and stores nothing of its batch", () => {
    const sql = freshStation();
    expect(() => importRows(sql, "samples", [sample(DAY_START), { ts: "x" }], ZONE, NOW)).toThrow(/Expected number/);
    expect(sql.one("SELECT COUNT(*) AS n FROM samples")).toEqual({ n: 0 });
  });

  it("reads tables longer than a page to the end, once", () => {
    const sql = freshStation();
    sql.tx(() => {
      for (let i = 0; i < 4001; i++)
        sql.run("INSERT INTO device_samples (sn, ts, data) VALUES (?, ?, '[]')", `SN${i % 3}`, Math.floor(i / 3));
    });
    const rows = [...exportRows(sql, "device_samples")] as { sn: string; ts: number }[];
    expect(new Set(rows.map((r) => `${r.ts}/${r.sn}`)).size).toBe(4001);
    expect(rows).toHaveLength(4001);
  });

  it("applies the operator settings limits to every restored row atomically", () => {
    const sql = freshStation();
    const settings = { cap_kwh: 15, low_soc: 25, cutoff_soc: 12, rate: 4.3 };
    const before = [...exportRows(sql, "settings")];
    for (const invalid of [{ low_soc: 0 }, { rate: -1 }, { cap_kwh: 201 }, { cutoff_soc: 1.5 }]) {
      expect(() => importRows(sql, "settings", [settings, { ...settings, ...invalid }], ZONE, NOW)).toThrow(/Invalid/);
      expect([...exportRows(sql, "settings")]).toEqual(before);
    }
  });

  it("restores a settings backup made before the cutoff was kept", () => {
    const sql = freshStation();
    importRows(sql, "settings", [{ cap_kwh: 15, low_soc: 25, rate: 4.3 }], ZONE, NOW);
    expect([...exportRows(sql, "settings")]).toEqual([{ cap_kwh: 15, low_soc: 25, cutoff_soc: null, rate: 4.3 }]);
  });
});
