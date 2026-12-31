import { describe, it, expect } from "vitest";
import { batteryHealth, discharges } from "./health";
import { KYIV } from "../../../shared/siteTime";

const DAY = 86_400;
const T0 = Math.floor(1_790_000_000 / DAY) * DAY - 3600; // a 10 h stretch stays inside one station day

/** A discharge of a `capKwh` pack from `from` %, read every five minutes. */
const discharge = (hours: number, kw: number, from: number, capKwh: number, t0 = T0) =>
  Array.from({ length: hours * 12 + 1 }, (_, i) => ({
    ts: t0 + i * 300,
    batt_power: kw * 1000,
    soc: from - ((kw * (i / 12)) / capKwh) * 100,
  }));

describe("discharges", () => {
  it("measures the capacity by the energy a drop in charge gave", () => {
    const [found, ...more] = discharges(discharge(6, 2, 100, 20));
    expect(more).toEqual([]);
    expect(found.drop).toBeGreaterThan(58); // of 60 %: from the first drop on
    expect(found.capKwh).toBeCloseTo(20, 5);
  });

  it("does not count what a full pack gives before its first drop", () => {
    const full = Array.from({ length: 10 }, (_, i) => ({ ts: T0 - (10 - i) * 300, batt_power: 2000, soc: 100 }));
    expect(discharges([...full, ...discharge(6, 2, 100, 20)])[0].capKwh).toBeCloseTo(20, 5);
  });

  it("goes on when the charge slips back a percent", () => {
    const samples = discharge(6, 2, 100, 20).map((s, i) => (i === 40 ? { ...s, soc: s.soc + 1 } : s));
    expect(discharges(samples)).toHaveLength(1);
  });

  it("splits at a gap and leaves out a shallow stretch", () => {
    const deep = discharge(2, 2, 100, 20);
    const shallow = discharge(1, 2, 70, 20, deep.at(-1)!.ts + 3600);
    expect(discharges([...deep, ...shallow])).toHaveLength(1);
  });

  it("splits where the charge or the power is unknown", () => {
    const samples = discharge(2, 2, 100, 20);
    expect(discharges(samples.map((s, i) => (i === 12 ? { ...s, soc: null } : s)))).toEqual([]);
    expect(discharges(samples.map((s, i) => (i === 12 ? { ...s, batt_power: null } : s)))).toEqual([]);
  });
});

describe("batteryHealth", () => {
  const threeDays = [0, 1, 2].flatMap((d) => discharge(6, 2, 95, 18, T0 + d * DAY));

  it("compares the pack with its rating and counts its cycles", () => {
    const h = batteryHealth(threeDays, 20, 3, KYIV)!;
    expect(h.capKwh).toBeCloseTo(18, 5);
    expect(h).toMatchObject({ days: 3, ratedKwh: 20, soh: 90, cycles: 1.8, dod: { avg: 67, lowDays: 0 } });
  });

  it("calls a pack that holds more than its rating whole", () => {
    expect(batteryHealth(threeDays, 17.5, 3, KYIV)!.soh).toBe(100);
  });

  it("counts a run down to 0 %", () => {
    const h = batteryHealth(discharge(10, 2, 100, 20), 20, 1, KYIV)!;
    expect(h.capKwh).toBeCloseTo(20, 5);
    expect(h.dod.minSoc).toBeCloseTo(0, 5);
    expect(h.dod.lowDays).toBe(1);
  });

  it("says nothing without a battery at work", () => {
    expect(
      batteryHealth(
        Array.from({ length: 100 }, (_, i) => ({ ts: T0 + i * 300, batt_power: 0, soc: 0 })),
        null,
        1,
        KYIV,
      ),
    ).toBeNull();
  });
});
