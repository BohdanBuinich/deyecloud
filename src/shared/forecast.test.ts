import { describe, expect, it } from "vitest";
import { forecast } from "./forecast";

const T = 1_800_000_000;
const base = { soc: 60, capKwh: 10, cutoffSoc: 10, now: T };

describe("forecast off mains", () => {
  it("counts down to the cutoff, not to 0 %", () => {
    const f = forecast({ ...base, avgBattW: 2500, highBattW: 2500, loadW: 2500, gridOn: false });
    expect(f.empty?.from.hours).toBeCloseTo(2, 5);   // (60 − 10) % of 10 kWh at 2.5 kW
    expect(f.empty?.to.hours).toBeCloseTo(2, 5);
  });

  it("gives a range from the high draw of the last hour to the 15-minute average", () => {
    const f = forecast({ ...base, avgBattW: 2000, highBattW: 4000, loadW: 2000, gridOn: false });
    expect(f.empty?.from.hours).toBeCloseTo(1.25, 5);
    expect(f.empty?.to.hours).toBeCloseTo(2.5, 5);
    expect(f.empty!.from.at).toBeLessThan(f.empty!.to.at);
  });

  it("never lets the high draw be lower than the average", () => {
    const f = forecast({ ...base, avgBattW: 2000, highBattW: 1000, loadW: 2000, gridOn: false });
    expect(f.empty?.from.hours).toBeCloseTo(2.5, 5);
  });

  it("says only \"longer than four days\" past the horizon", () => {
    const f = forecast({ ...base, capKwh: 60, avgBattW: 400, highBattW: 700, loadW: 400, gridOn: false });  // 30 kWh: 43 h – 75 h
    expect(f.empty?.from).toMatchObject({ hours: expect.closeTo(42.9, 1) });
    expect(f.empty?.from.beyond).toBeUndefined();
    const slow = forecast({ ...base, capKwh: 60, avgBattW: 200, highBattW: 300, loadW: 200, gridOn: false });  // 100 h – 150 h
    expect(slow.empty?.from).toEqual({ hours: 96, at: expect.any(Number), beyond: true });
    expect(slow.empty?.to.beyond).toBe(true);
    const open = forecast({ ...base, capKwh: 60, avgBattW: 250, highBattW: 500, loadW: 250, gridOn: false });  // 60 h – 120 h
    expect(open.empty?.from.beyond).toBeUndefined();
    expect(open.empty?.to).toMatchObject({ hours: 96, beyond: true });
  });

  it("says nothing when the charge is at the cutoff already, or the battery is idle", () => {
    expect(forecast({ ...base, soc: 10, avgBattW: 2000, highBattW: 2000, loadW: 2000, gridOn: false }).empty).toBeUndefined();
    expect(forecast({ ...base, avgBattW: 20, highBattW: 20, loadW: 20, gridOn: false }).empty).toBeUndefined();
  });

  it("keeps a four-day estimate and omits a runtime based on missing power", () => {
    const input = { ...base, capKwh: 48, avgBattW: 250, highBattW: null, loadW: 250, gridOn: false };
    expect(forecast(input).empty?.to).toEqual({ hours: 96, at: T + 96 * 3600 });
    expect(forecast({ ...input, avgBattW: Number.NaN })).toEqual({});
  });
});

describe("forecast on mains", () => {
  it("says when the battery is full and how long it would carry the load, down to the cutoff", () => {
    const f = forecast({ ...base, avgBattW: -2000, highBattW: null, loadW: 1000, gridOn: true });
    expect(f.full?.hours).toBeCloseTo(2, 5);
    expect(f.reserve?.hours).toBeCloseTo(5, 5);
  });

  it("gives a reserve past the horizon as \"beyond\", and no full time beyond two days", () => {
    const f = forecast({ ...base, capKwh: 60, avgBattW: -60, highBattW: null, loadW: 200, gridOn: true });
    expect(f.reserve).toMatchObject({ hours: 96, beyond: true });
    expect(f.full).toBeUndefined();  // 24 kWh at 60 W: 400 h
  });

  it("gives no answer without a capacity or a charge", () => {
    expect(forecast({ ...base, capKwh: null, avgBattW: 2500, highBattW: 2500, loadW: 2500, gridOn: false })).toEqual({});
    expect(forecast({ ...base, soc: null, avgBattW: 2500, highBattW: 2500, loadW: 2500, gridOn: false })).toEqual({});
  });

  it("rounds times to five minutes", () => {
    const f = forecast({ ...base, avgBattW: 2345, highBattW: 3456, loadW: 2000, gridOn: false });
    expect(f.empty!.from.at % 300).toBe(0);
  });
});
