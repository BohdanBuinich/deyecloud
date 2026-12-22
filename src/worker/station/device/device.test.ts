import { describe, expect, it } from "vitest";
import { midChargeVoltage } from "./midCharge";
import { buildSnapshot, readDevice } from "./snapshot";
import { readTrends, storeTrends } from "./trends";
import { station as freshStation } from "../../../../test/support/sql";

const NOW = 1_797_000_000;
const report = (at: number, points: Record<string, string>, state = 1) =>
  ({ sn: "SN1", at, state, points: Object.entries(points).map(([key, value]) => ({ key, value, unit: "V" })) });

describe("buildSnapshot", () => {
  const inverter = { sn: "SN1", type: "INVERTER", connected: true };

  it("marks a recent online report online and keeps only its own alarms", () => {
    const alarms = [
      { alertId: "1", deviceSn: "SN1", name: "F1", level: 2, impact: 0, start: NOW - 100, end: null, status: 0 },
      { alertId: "2", deviceSn: "OTHER", name: "F2", level: 2, impact: 0, start: NOW - 100, end: null, status: 0 },
    ];
    const s = buildSnapshot(inverter, report(NOW - 30, { SOC: "50" }), alarms, [1, 2], NOW, { v: 230 });
    expect(s).toMatchObject({ sn: "SN1", online: true, availability: { status: "online" }, battChannelsActive: [1, 2], gridNominal: { v: 230 } });
    expect(s.alarms?.active.map((a) => a.alertId)).toEqual(["1"]);
  });

  it("marks a report older than twelve minutes offline", () => {
    expect(buildSnapshot(inverter, report(NOW - 800, { SOC: "50" }), null, [], NOW, {}).availability?.status).toBe("offline");
  });

  it("keeps the newest resolutions ordered by their end time, even if the alarm started earlier", () => {
    const day = 86_400;
    const base = { deviceSn: "SN1", name: "F13", level: 2, impact: 0, status: 0 };
    const alarms = [
      { ...base, alertId: "earlier", start: NOW - 2 * day, end: NOW - day },
      { ...base, alertId: "ongoing", start: NOW - 60, end: null },
      { ...base, alertId: "resolved", start: NOW - 8 * day, end: NOW - 3600 },
      { ...base, alertId: "outside-window", start: NOW - 9 * day, end: NOW - 8 * day },
    ];
    const snapshot = buildSnapshot(inverter, report(NOW - 30, { SOC: "50" }), alarms, [], NOW, {});
    expect(snapshot.alarms?.active.map((a) => a.alertId)).toEqual(["ongoing"]);
    expect(snapshot.alarms?.recent.map((a) => a.alertId)).toEqual(["resolved", "earlier"]);
  });
});

describe("readDevice", () => {
  it("returns the stored snapshot, or null when its time is invalid", () => {
    const sql = freshStation();
    expect(readDevice(sql, NOW)).toBeNull();
    sql.run("INSERT INTO device (sn, snapshot, snapshot_at) VALUES ('SN1', ?, ?)", JSON.stringify({ sn: "SN1", collectionTime: NOW - 10, dataList: [] }), NOW);
    expect(readDevice(sql, NOW)?.sn).toBe("SN1");
    sql.run("UPDATE device SET snapshot = ?", JSON.stringify({ sn: "SN1", collectionTime: NOW + 3600, dataList: [] }));
    expect(readDevice(sql, NOW)).toBeNull();
  });
});

describe("readTrends", () => {
  it("averages numeric points per bucket and ignores other keys and text values", () => {
    const sql = freshStation();
    const row = (ts: number, v: string) => sql.run("INSERT INTO device_samples (sn, ts, data) VALUES ('SN1', ?, ?)", ts,
      JSON.stringify([{ key: "BatteryVoltage", value: v, unit: "V" }, { key: "Other", value: "1", unit: "" }]));
    const start = Math.floor((NOW - 3 * 3600) / 900) * 900;
    row(start, "50"); row(start + 60, "52"); row(start + 900, "n/a");
    const t = readTrends(sql, "SN1", ["BatteryVoltage"], 1, NOW);
    expect(t.bucketSeconds).toBe(900);
    expect(t.series.BatteryVoltage).toEqual({ unit: "V", points: [{ t: start, avg: 51, min: 50, max: 52 }] });
  });

  it("keeps the energized minimum in a bucket with an outage and skips future readings", () => {
    const sql = freshStation();
    const start = Math.floor((NOW - 3600) / 900) * 900;
    const row = (ts: number, v: number) => sql.run("INSERT INTO device_samples (sn, ts, data) VALUES ('SN1', ?, ?)", ts,
      JSON.stringify([{ key: "GridVoltageL2", value: String(v), unit: "V" }]));
    row(start, 0);
    row(start + 60, 215);
    row(start + 900, 0);
    row(NOW + 60, 170);

    const trends = readTrends(sql, "SN1", ["GridVoltageL2"], 1, NOW);
    expect(trends.series.GridVoltageL2.points).toEqual([
      { t: start, avg: 107.5, min: 0, max: 215, minOn: 215 },
      { t: start + 900, avg: 0, min: 0, max: 0, minOn: null },
    ]);
  });
});

describe("midChargeVoltage", () => {
  it("follows the battery voltage seen between 40 and 60 % as reports arrive", () => {
    const sql = freshStation();
    expect(midChargeVoltage(sql, "SN1")).toBeNull();
    storeTrends(sql, [report(NOW - 600, { BatteryVoltage: "53.6", BMSSOC: "95" })], NOW);
    expect(midChargeVoltage(sql, "SN1")).toBeNull();
    storeTrends(sql, [report(NOW - 300, { BatteryVoltage: "51.0", BMSVoltage: "51.4", BMSSOC: "50" })], NOW);
    expect(midChargeVoltage(sql, "SN1")).toBeCloseTo(51.2);
    storeTrends(sql, [report(NOW, { BatteryVoltage: "52.2", SOC: "45" })], NOW);
    const v = midChargeVoltage(sql, "SN1")!;
    expect(v).toBeGreaterThan(51.2);
    expect(v).toBeLessThan(51.3);
  });

  it("ignores a report it already stored, and values that are not voltages", () => {
    const sql = freshStation();
    storeTrends(sql, [report(NOW, { BatteryVoltage: "51.2", BMSSOC: "50" })], NOW);
    storeTrends(sql, [report(NOW, { BatteryVoltage: "60.0", BMSSOC: "50" })], NOW);
    storeTrends(sql, [report(NOW + 900, { BatteryVoltage: "0.4", BMSSOC: "50" })], NOW + 900);
    expect(midChargeVoltage(sql, "SN1")).toBeCloseTo(51.2);
  });
});
