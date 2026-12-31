import { describe, expect, it, vi } from "vitest";
import { fakeDeye, type DeyeRoutes } from "../../../../test/support/deye";
import { NOW } from "../../../../test/support/readings";
import { station as freshStation } from "../../../../test/support/sql";
import { KYIV } from "../../../shared/siteTime";
import { fetchReading } from "./fetch";
import { applyReading } from "./store";

vi.spyOn(console, "warn").mockImplementation(() => {});

describe("fetchReading", () => {
  const latest = { success: true, lastUpdateTime: NOW - 30, consumptionPower: 800, batterySOC: 90 };
  const routes = (clock: () => number = () => NOW): DeyeRoutes => ({
    "/station/latest": latest,
    "/station/device": {
      success: true,
      deviceListItems: [{ deviceSn: "SN1", deviceType: "INVERTER", connectStatus: 1 }],
    },
    "/device/latest": (b: { deviceList: string[] }) => ({
      success: true,
      deviceDataList: b.deviceList.map((sn) => ({
        deviceSn: sn,
        collectionTime: clock() - 20,
        deviceState: 1,
        dataList: [
          { key: "SOC", value: "91", unit: "%" },
          { key: "BatteryCurrent1", value: "5", unit: "A" },
        ],
      })),
    }),
    "/station/alertList": { success: true, stationAlertItems: [] },
    "/station/history": { success: true, stationDataItems: [{ year: 2026, month: 12, day: 11, consumptionValue: 5 }] },
  });

  it("asks for the inventory once an hour and alarms and energy every five minutes", async () => {
    const sql = freshStation();
    let now = NOW;
    const { deye, calls } = fakeDeye(
      sql,
      routes(() => now),
      () => now,
    );
    for (let i = 0; i < 6; i++) {
      applyReading(sql, await fetchReading({ deye, sql, now, zone: KYIV, nominal: {} }), now, KYIV);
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
    const { deye } = fakeDeye(
      sql,
      routes(() => now),
      () => now,
    );
    for (let i = 0; i < 20; i++) {
      applyReading(sql, await fetchReading({ deye, sql, now, zone: KYIV, nominal: {} }), now, KYIV);
      now += 60;
    }
    expect(sql.one("SELECT COUNT(*) AS n FROM device_samples")).toEqual({ n: 2 });
    expect(JSON.parse(sql.one<{ channels: string }>("SELECT channels FROM device")!.channels)).toEqual({
      1: NOW + 840 - 20,
    });
    expect(sql.one<{ snapshot: string }>("SELECT snapshot FROM device")?.snapshot).toContain(
      '"battChannelsActive":[1]',
    );
  });

  it("uses the known inverter on an inventory failure and retries the refresh next time", async () => {
    const sql = freshStation();
    const stale = NOW - 4000;
    sql.run(
      "UPDATE health SET inventory = ?, inventory_at = ?",
      JSON.stringify([{ sn: "SN1", type: "INVERTER", connected: true }]),
      stale,
    );
    const { deye, calls } = fakeDeye(sql, {
      ...routes(),
      "/station/device": { success: false, msg: "inventory unavailable" },
    });
    const ctx = { deye, sql, now: NOW, zone: KYIV, nominal: {} };
    expect((await fetchReading(ctx)).device?.sn).toBe("SN1");
    expect(sql.one("SELECT inventory_at FROM health")).toEqual({ inventory_at: stale });
    await fetchReading(ctx);
    expect(calls.filter((path) => path === "/station/device")).toHaveLength(2);
  });

  const WHOLE = { TotalSolarPower: 0, TotalConsumptionPower: 800, TotalGridPower: 800, BatteryPower: 0, SOC: 91 };
  const inverter = (points: object, at = NOW - 20) => ({
    success: true,
    deviceDataList: [
      {
        deviceSn: "SN1",
        collectionTime: at,
        deviceState: 1,
        dataList: Object.entries(points).map(([key, value]) => ({ key, value: String(value), unit: "" })),
      },
    ],
  });

  it("does not ask the station when the inverter's reading is whole", async () => {
    const sql = freshStation();
    const { deye, calls } = fakeDeye(sql, { ...routes(), "/device/latest": inverter(WHOLE) });
    const f = await fetchReading({ deye, sql, now: NOW, zone: KYIV, nominal: {} });
    expect(calls).not.toContain("/station/latest");
    expect(f).toMatchObject({ station: null, error: null });
    expect(applyReading(sql, f, NOW, KYIV).observedAt).toBe(NOW - 20);
  });

  it("asks the station when the inverter is silent, incomplete or late", async () => {
    for (const answer of [{ success: false, msg: "down" }, inverter({ SOC: 91 }), inverter(WHOLE, NOW - 400)]) {
      const sql = freshStation();
      const { deye } = fakeDeye(sql, { ...routes(), "/device/latest": answer });
      const f = await fetchReading({ deye, sql, now: NOW, zone: KYIV, nominal: {} });
      expect(f.station?.usePower).toBe(800);
      expect(applyReading(sql, f, NOW, KYIV).observedAt).toBe(NOW - 30);
    }
  });

  it("keeps an incomplete inverter reading when the station call fails, and says why there is none at all", async () => {
    const sql = freshStation();
    const down = { ...routes(), "/station/latest": { success: false, msg: "down" } };
    const partial = await fetchReading({ deye: fakeDeye(sql, down).deye, sql, now: NOW, zone: KYIV, nominal: {} });
    expect(partial.device?.sn).toBe("SN1");
    expect(applyReading(sql, partial, NOW, KYIV).observedAt).toBe(NOW - 20);
    const none = await fetchReading({
      deye: fakeDeye(freshStation(), { ...down, "/device/latest": { success: false, msg: "down" } }).deye,
      sql: freshStation(),
      now: NOW,
      zone: KYIV,
      nominal: {},
    });
    expect(() => applyReading(freshStation(), none, NOW, KYIV)).toThrow("down");
  });
});
