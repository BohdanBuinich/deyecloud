import { describe, expect, it } from "vitest";
import { batteryForecast, type ForecastInput } from "./forecast";

const AT = 1_798_000_200;
/** Readings of the last `hours`: a building that draws `watts`. */
const readings = (watts: number, { soc = 60, batt_power = watts, hours = 24 } = {}) =>
  Array.from({ length: hours * 20 }, (_, i) => ({
    ts: AT - (hours * 20 - 1 - i) * 180,
    use_power: watts,
    batt_power,
    grid_power: null,
    soc,
    grid_v: null,
  }));
/** 60 % of a 20 kWh pack, off mains. */
const ask = (over: Partial<ForecastInput> = {}) =>
  batteryForecast({
    observedAt: AT,
    soc: 60,
    gridOn: false,
    samples: readings(2000),
    capKwh: 20,
    cutoffSoc: 10,
    margin: 0.1,
    chargeTimes: {},
    ...over,
  });
const hours = (at: number | null | undefined) => (at! - AT) / 3600;

describe("off mains", () => {
  it("counts down to the cutoff, with the station's own margin", () => {
    const { empty, full, reserveHours } = ask(); // 50 % of 20 kWh at 2 kW is 5 h
    expect(empty!.cutoffSoc).toBe(10);
    expect(hours(empty!.from)).toBeCloseTo(4.5, 1);
    expect(hours(empty!.to)).toBeCloseTo(5.5, 1);
    expect(empty!.from % 300).toBe(0);
    expect([full, reserveHours]).toEqual([null, null]);
  });

  it("takes the widest range while its accuracy is unknown, or the load is known by a part of a day", () => {
    expect(hours(ask({ margin: null }).empty!.from)).toBeCloseTo(3.5, 1);
    expect(hours(ask({ samples: readings(2000, { hours: 3 }) }).empty!.from)).toBeCloseTo(3.5, 1);
  });

  it("has no answer at the cutoff, without a capacity, or without a known load", () => {
    expect(ask({ soc: 10 }).empty).toBeNull();
    expect(ask({ soc: 6 }).empty).toBeNull();
    expect(ask({ capKwh: null }).empty).toBeNull();
    expect(ask({ samples: [] }).empty).toBeNull();
  });
});

describe("on mains", () => {
  const charging = {
    gridOn: true,
    soc: 98,
    samples: [
      ...readings(2000, { soc: 97, batt_power: 0 }).slice(0, -1),
      ...readings(2000, { soc: 98, batt_power: -6500 }).slice(-1),
    ],
  };

  it("says when the battery is full and how long it would last", () => {
    const { empty, full, reserveHours } = ask({ ...charging, chargeTimes: { 97: 300, 98: 600, 99: 900 } });
    expect(empty).toBeNull();
    expect(full).toBe(AT + 1500);
    expect(reserveHours).toBeCloseTo(8.8, 5); // 88 % of 20 kWh at 2 kW
  });

  it("gives only the reserve when nothing was learned about charging", () => {
    expect(ask(charging)).toMatchObject({ full: null, reserveHours: expect.closeTo(8.8, 5) });
  });
});
