import { describe, expect, it } from "vitest";
import { inverterSuffices, observation } from "./observation";

const NOW = 1_797_000_000;
const station = (at: number, over: object = {}) => ({
  at,
  genPower: 0,
  usePower: 800,
  gridPower: 800,
  battPower: 0,
  soc: 90,
  ...over,
});

describe("observation", () => {
  const device = (at: number, points: Record<string, string>) => ({
    sn: "SN",
    type: "INVERTER",
    online: true,
    collectionTime: at,
    dataList: Object.entries(points).map(([key, value]) => ({ key, value, unit: "" })),
    availability: { status: "online" as const },
  });

  it("prefers the inverter and fills the rest from the station", () => {
    const o = observation(
      station(NOW - 60, { usePower: 1 }),
      device(NOW - 30, { TotalConsumptionPower: "900", GridVoltageL1: "230", GridVoltageL2: "228" }),
      NOW,
    );
    expect(o).toMatchObject({ usePower: 900, gridPower: 800, gridV: 230, soc: 90, observedAt: NOW - 60 });
  });

  it("does not mix sources more than five minutes apart", () => {
    const o = observation(station(NOW - 1000), device(NOW - 30, { TotalConsumptionPower: "900" }), NOW);
    expect(o).toMatchObject({ usePower: 900, gridPower: null, soc: null, observedAt: NOW - 30 });
  });

  it("has no time without a usable source", () => {
    expect(observation(null, null, NOW).observedAt).toBeNull();
  });

  it("finds the inverter enough only when it is whole and recent", () => {
    const whole = {
      TotalSolarPower: "0",
      TotalConsumptionPower: "900",
      TotalGridPower: "900",
      BatteryPower: "0",
      SOC: "90",
    };
    expect(inverterSuffices(device(NOW - 200, whole), NOW)).toBe(true);
    expect(inverterSuffices(device(NOW - 301, whole), NOW)).toBe(false);
    expect(inverterSuffices(device(NOW - 200, { ...whole, SOC: "n/a" }), NOW)).toBe(false);
    expect(inverterSuffices({ ...device(NOW - 200, whole), availability: { status: "offline" } }, NOW)).toBe(false);
    expect(inverterSuffices(null, NOW)).toBe(false);
  });
});
