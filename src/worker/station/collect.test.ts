import { describe, expect, it } from "vitest";
import { applyReading, fetchReading, readReading, type Fetched } from "./collect";
import { observation } from "./observe";
import { station as freshStation } from "../../../test/support/sql";
import { fakeDeye, type DeyeRoutes } from "../../../test/support/deye";

const NOW = 1_797_000_000; // 2026-12-10 ~ 18:40 Kyiv
const ZONE = "Europe/Kyiv";
const station = (at: number, over: object = {}) => ({ at, genPower: 0, usePower: 800, gridPower: 800, battPower: 0, soc: 90, ...over });
const fetched = (over: Partial<Fetched> = {}): Fetched =>
  ({ station: station(NOW - 30), stationError: null, device: null, trendReports: [], energy: null, ...over });

describe("observation", () => {
  const device = (at: number, points: Record<string, string>) => ({ sn: "SN", type: "INVERTER", online: true, collectionTime: at,
    dataList: Object.entries(points).map(([key, value]) => ({ key, value, unit: "" })), availability: { status: "online" as const } });

  it("prefers the inverter and fills the rest from the station", () => {
    const o = observation(station(NOW - 60, { usePower: 1 }), device(NOW - 30, { TotalConsumptionPower: "900", GridVoltageL1: "230", GridVoltageL2: "228" }), NOW);
    expect(o).toMatchObject({ usePower: 900, gridPower: 800, gridV: 230, soc: 90, socKnown: true, observedAt: NOW - 60 });
  });

  it("does not mix sources more than five minutes apart", () => {
    const o = observation(station(NOW - 1000), device(NOW - 30, { TotalConsumptionPower: "900" }), NOW);
    expect(o).toMatchObject({ usePower: 900, gridPower: null, soc: 0, socKnown: false, observedAt: NOW - 30 });
  });

  it("has no time without a usable source", () => {
    expect(observation(null, null, NOW).observedAt).toBeNull();
  });
});

describe("applyReading", () => {
  it("stores a fresh reading as sample, latest reading and day totals", () => {
    const sql = freshStation();
    const totals = { gen: 0, use: 12, buy: 10, sell: 0, charge: 3, discharge: 1 };
    const out = applyReading(sql, fetched({ energy: { day: "2026-12-10", totals } }), NOW, ZONE);
    const minute = Math.floor((NOW - 30) / 60) * 60;
    expect(out).toMatchObject({ sampleTs: minute, previousTs: null, frozen: false });
    expect(sql.all("SELECT ts, use_power, grid_power, soc FROM samples")).toEqual([{ ts: minute, use_power: 800, grid_power: 800, soc: 90 }]);
    expect(readReading(sql)).toMatchObject({ observedAt: NOW - 30, soc: 90, socKnown: true, usePower: 800 });
    expect(sql.one("SELECT use, buy FROM daily WHERE day='2026-12-10'")).toEqual({ use: 12, buy: 10 });
    expect(sql.one("SELECT last_poll_ok, frozen_since FROM health")).toEqual({ last_poll_ok: NOW, frozen_since: null });
  });

  it("frozen reading writes health only", () => {
    const sql = freshStation();
    const old = NOW - 3600;
    const out = applyReading(sql, fetched({ station: station(old) }), NOW, ZONE);
    expect(out.frozen).toBe(true);
    expect(sql.one("SELECT COUNT(*) AS n FROM samples")).toEqual({ n: 0 });
    expect(sql.one("SELECT frozen_since FROM health")).toEqual({ frozen_since: old });
    applyReading(sql, fetched({ station: station(old) }), NOW + 60, ZONE);
    expect(sql.one("SELECT frozen_since FROM health")).toEqual({ frozen_since: old });
  });

  it("merges a second reading of the same minute without erasing known values", () => {
    const sql = freshStation();
    applyReading(sql, fetched(), NOW, ZONE);
    applyReading(sql, fetched({ station: station(NOW - 20, { soc: undefined, usePower: 700 }) }), NOW + 10, ZONE);
    expect(sql.one("SELECT use_power, soc FROM samples")).toEqual({ use_power: 700, soc: 90 });
  });

  it("reports the newest earlier sample", () => {
    const sql = freshStation();
    applyReading(sql, fetched(), NOW, ZONE);
    const out = applyReading(sql, fetched({ station: station(NOW + 90) }), NOW + 120, ZONE);
    expect(out.previousTs).toBe(Math.floor((NOW - 30) / 60) * 60);
  });

  it("never lets an older reading replace the latest one", () => {
    const sql = freshStation();
    applyReading(sql, fetched(), NOW, ZONE);
    applyReading(sql, fetched({ station: station(NOW - 300, { soc: 10 }) }), NOW + 60, ZONE);
    expect(readReading(sql)?.soc).toBe(90);
  });
});

describe("fetchReading", () => {
  const latest = { success: true, stationDataItems: [{ lastUpdateTime: NOW - 30, consumptionPower: 800, batterySOC: 90 }] };
  const routes = (clock: () => number = () => NOW): DeyeRoutes => ({
    "/station/latest": latest,
    "/station/device": { success: true, deviceListItems: [{ deviceSn: "SN1", deviceType: "INVERTER", connectStatus: 1 }] },
    "/device/latest": (b: { deviceList: string[] }) => ({ success: true, deviceDataList: b.deviceList.map((sn) => ({
      deviceSn: sn, collectionTime: clock() - 20, deviceState: 1, dataList: [{ key: "SOC", value: "91", unit: "%" }, { key: "BatteryCurrent1", value: "5", unit: "A" }] })) }),
    "/station/alertList": { success: true, stationAlertItems: [] },
    "/station/history": { success: true, stationDataItems: [{ year: 2026, month: 12, day: 10, consumptionValue: 5 }] },
  });

  it("asks for the inventory once an hour and alarms and energy every five minutes", async () => {
    const sql = freshStation();
    let now = NOW;
    const { deye, calls } = fakeDeye(sql, routes(() => now), () => now);
    for (let i = 0; i < 6; i++) {
      applyReading(sql, await fetchReading(deye, sql, now, ZONE, {}), now, ZONE);
      now += 60;
    }
    const count = (p: string) => calls.filter((c) => c === p).length;
    expect(count("/station/latest")).toBe(6);
    expect(count("/device/latest")).toBe(6);
    expect(count("/station/device")).toBe(1);
    expect(count("/station/alertList")).toBe(2);
    expect(count("/station/history")).toBe(2);
  });

  it("records inverter history every fifteen minutes and learns battery channels", async () => {
    const sql = freshStation();
    let now = NOW;
    const { deye } = fakeDeye(sql, routes(() => now), () => now);
    for (let i = 0; i < 20; i++) {
      applyReading(sql, await fetchReading(deye, sql, now, ZONE, {}), now, ZONE);
      now += 60;
    }
    expect(sql.one("SELECT COUNT(*) AS n FROM device_samples")).toEqual({ n: 2 });
    expect(JSON.parse(sql.one<{ channels: string }>("SELECT channels FROM device")!.channels)).toEqual({ 1: NOW + 840 - 20 });
    expect(sql.one<{ snapshot: string }>("SELECT snapshot FROM device")?.snapshot).toContain("\"battChannelsActive\":[1]");
  });

  it("keeps the inverter reading when the station call fails", async () => {
    const sql = freshStation();
    const { deye } = fakeDeye(sql, { ...routes(), "/station/latest": { success: false, msg: "down" } });
    const f = await fetchReading(deye, sql, NOW, ZONE, {});
    expect(f.station).toBeNull();
    expect(f.stationError).toBeInstanceOf(Error);
    expect(f.device?.sn).toBe("SN1");
  });
});
