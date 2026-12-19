import { describe, it, expect } from "vitest";
import { analyze } from "../analysis";

describe("analyze headline clock", () => {
  it("renders the station clock in HH:MM", () => {
    const l: any = { updatedAt: Date.parse("2026-09-23T08:58:00Z") / 1000, genPower: 2020, usePower: 1080, gridPower: 100, battPower: -950, soc: 90,
      genToday: 30.5, useToday: 33.6, buyToday: 13.5, sellToday: 0, chargeToday: 13.1, dischargeToday: 2.7, genTotal: 4000, battStatus: "CHARGE", gridStatus: "PURCHASE", warningStatus: "NORMAL", selfSufficiency: 60 };
    const head = analyze(l, 12).find((i) => i.title.startsWith("На "))!;
    expect(head.title).toContain("11:58");
    expect(head.title).not.toMatch(/\d+\.\d+:00/);
  });
});
