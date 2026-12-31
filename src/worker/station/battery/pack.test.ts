import { describe, expect, it } from "vitest";
import { cutoffCharge, ratedEnergy } from "./pack";

describe("ratedEnergy", () => {
  const rated = (ah: string, volts: string) =>
    ratedEnergy({
      dataList: [
        { key: "BatteryRatedCapacity", value: ah, unit: "AH" },
        { key: "BMSChargeVoltage", value: volts, unit: "V" },
      ],
    });

  it("is known for a pack of any voltage", () => {
    expect(rated("100", "691.20")).toBe(61.4); // 192 cells
    expect(rated("400", "57.6")).toBe(20.5); // 16 cells
  });

  it("is unknown when the BMS does not say", () => {
    expect(rated("0", "57.6")).toBeNull();
    expect(ratedEnergy({ dataList: [] })).toBeNull();
    expect(ratedEnergy(null)).toBeNull();
  });
});

describe("cutoffCharge", () => {
  it("takes Deye's shutdown level first, then the operator's, then 10 %", () => {
    expect(cutoffCharge(15, 20)).toBe(15);
    expect(cutoffCharge(null, 20)).toBe(20);
    expect(cutoffCharge(null, 0)).toBe(0);
    expect(cutoffCharge(null, null)).toBe(10);
  });

  it("ignores a Deye value no inverter would use", () => {
    expect(cutoffCharge(95, null)).toBe(10);
  });
});
