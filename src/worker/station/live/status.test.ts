import { describe, expect, it } from "vitest";
import { station } from "../../../../test/support/sql";
import type { Reading } from "../../../shared/contract";
import type { StationEnv } from "../config";
import { batteryJob, type Learned } from "../jobs/battery";
import { cutoffJob } from "../jobs/cutoff";
import { saveJob } from "../jobs/store";
import type { Sql } from "../storage/sql";
import { buildStatus } from "./status";

const AT = 1_798_000_200;
const OFF: Reading = { observedAt: AT, soc: 60, battPower: 2000, usePower: 2000, gridPower: 0, gridV: 0 };

/** A day at 2 kW behind a pack rated 20.5 kWh, and the newest reading. */
function storage(reading: Partial<Reading> = {}, sns = ["SN1"]): Sql {
  const sql = station(),
    r = { ...OFF, ...reading };
  for (let ts = AT - 86_220; ts <= AT; ts += 180)
    sql.run("INSERT INTO samples (ts, use_power, batt_power, soc) VALUES (?, 2000, 2000, 60)", ts);
  sql.run(
    "INSERT INTO reading (id, observed_at, soc, batt_power, use_power, grid_power, grid_v) VALUES (1, ?, ?, ?, ?, ?, ?)",
    r.observedAt,
    r.soc,
    r.battPower,
    r.usePower,
    r.gridPower,
    r.gridV,
  );
  sql.run(
    "INSERT INTO device (sn, snapshot, snapshot_at) VALUES ('SN1', ?, ?)",
    JSON.stringify({
      sn: "SN1",
      collectionTime: AT,
      alarms: { active: [{ level: 2 }, { level: 1 }], recent: [] },
      dataList: [
        { key: "BatteryRatedCapacity", value: "400", unit: "AH" },
        { key: "BMSChargeVoltage", value: "57.6", unit: "V" },
      ],
    }),
    AT,
  );
  sql.run("UPDATE health SET inventory = ?", JSON.stringify(sns.map((sn) => ({ sn, type: "INVERTER" }))));
  return sql;
}
const status = (sql: Sql, now = AT + 60) => buildStatus(sql, {} as StationEnv, now);
/** The middle of the forecast's range, in hours. */
const lasts = (sql: Sql) => {
  const { empty } = status(sql).forecast;
  return empty && (empty.from + empty.to) / 2 / 3600 - AT / 3600;
};
const keep = (sql: Sql, name: string, state: unknown) =>
  saveJob(sql, name, { next_run: AT, state, last_run: AT, last_error: null });
const learned: Learned = {
  health: { days: 60, ratedKwh: 20.5, capKwh: 40, soh: 100, cycles: 1, dod: { avg: 1, minSoc: 1, lowDays: 0 } },
  margin: 0.1,
  chargeTimes: {},
};

describe("the forecast in the status", () => {
  it("knows the pack by its rating from the first day, then as measured, then as the operator says", () => {
    const sql = storage();
    expect(lasts(sql)).toBeCloseTo(5.1, 1);
    keep(sql, batteryJob.name, learned);
    expect(lasts(sql)).toBeCloseTo(10, 1);
    sql.run("UPDATE settings SET cap_kwh = 8");
    expect(lasts(sql)).toBeCloseTo(2, 1);
  });

  it("does not take the rating of one pack for a station with two inverters", () => {
    expect(status(storage({}, ["SN1", "SN2"])).forecast.empty).toBeNull();
  });

  it("ignores a previous single-pack rating once a second inverter appears", () => {
    const sql = storage({}, ["SN1", "SN2"]);
    keep(sql, batteryJob.name, { ...learned, health: { ...learned.health, capKwh: null } });
    expect(status(sql).forecast.empty).toBeNull();
    sql.run("UPDATE settings SET cap_kwh = 8");
    expect(lasts(sql)).toBeCloseTo(2, 1);
  });

  it("counts down to the charge Deye says, else the operator's", () => {
    const sql = storage();
    sql.run("UPDATE settings SET cutoff_soc = 20");
    expect(status(sql).forecast.empty?.cutoffSoc).toBe(20);
    keep(sql, cutoffJob.name, 15);
    expect(status(sql).forecast.empty?.cutoffSoc).toBe(15);
  });

  it("falls back on the stored grid state, and says nothing when that is unknown too", () => {
    const sql = storage({ battPower: null, gridPower: null, gridV: null });
    expect(status(sql).forecast).toEqual({ empty: null, full: null, reserveHours: null });
    sql.run("INSERT INTO grid_spans (start, end, on_grid) VALUES (?, ?, 1)", AT - 600, AT);
    expect(status(sql).forecast.reserveHours).toBeGreaterThan(4);
  });

  it("says nothing by an old reading or an impossible charge", () => {
    expect(status(storage(), AT + 3600).forecast.empty).toBeNull();
    expect(status(storage({ soc: 130 })).forecast.empty).toBeNull();
  });
});

it("counts the active alarms and flags a fault", () => {
  const sql = storage();
  expect(status(sql).alarms).toEqual({ count: 2, fault: true });
  sql.run("DELETE FROM device");
  expect(status(sql).alarms).toEqual({ count: 0, fault: false });
});
