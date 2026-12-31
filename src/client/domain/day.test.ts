import { describe, expect, it } from "vitest";
import type { Sample } from "../../shared/power";
import { dayModel } from "./day";

const T0 = 1_766_095_200; // a midnight-aligned base
const MIN = 60,
  HOUR = 3600;
const S = (min: number, o: Partial<Sample> = {}): Sample => ({
  ts: T0 + min * MIN,
  use_power: 1000,
  grid_power: 1000,
  batt_power: 0,
  soc: 100,
  grid_v: 230,
  ...o,
});
/** Off mains; the battery's reading is a little under the load, as the inverter reports it. */
const off = (min: number, soc: number): Sample => S(min, { grid_power: 0, batt_power: 970, grid_v: 0, soc });
const slots = { starts: Array.from({ length: 24 }, (_, h) => T0 + h * HOUR), hours: [], end: T0 + 24 * HOUR };

describe("a day with the mains lost at 01:00, seen at 01:30", () => {
  const points = [
    ...Array.from({ length: 12 }, (_, i) => S(i * 5)),
    ...Array.from({ length: 6 }, (_, i) => off(60 + i * 5, 100 - i * 2)),
  ];
  // The server's spans, as of its last collection two minutes ago.
  const grid = [
    { from: T0, to: T0 + HOUR, on: true },
    { from: T0 + HOUR, to: T0 + 88 * MIN, on: false },
  ];
  const m = dayModel({ points, grid }, slots, T0 + 90 * MIN);

  it("splits each hour by where the power came from", () => {
    expect(m.hours[0]).toMatchObject({ known: true, energy: { grid: expect.closeTo(1, 6), batt: 0 } });
    expect(m.hours[1]).toMatchObject({ known: true, energy: { grid: 0, batt: expect.closeTo(0.5, 6) } });
    expect(m.hours[2]).toMatchObject({ future: true, known: false, energy: { grid: 0, batt: 0 } });
  });
  it("adds the hours up to the day, and gives the outage its share", () => {
    expect(m.energy).toEqual({ grid: expect.closeTo(1, 6), batt: expect.closeTo(0.5, 6) });
    expect(m.outages[0].energy).toEqual({ grid: 0, batt: expect.closeTo(0.5, 6) });
  });
  it("lists the ongoing outage with its charge change", () => {
    expect(m.outages).toHaveLength(1);
    expect(m.outages[0]).toMatchObject({ from: T0 + HOUR, to: T0 + 90 * MIN, ongoing: true, socFrom: 100, socTo: 90 });
    expect([m.outageMinutes, m.knownMinutes]).toEqual([30, 90]);
  });
});

it("divides an hour the mains was lost in at the moment it was lost", () => {
  const points = Array.from({ length: 12 }, (_, i) => (i < 3 ? S(i * 5) : off(i * 5, 100)));
  const grid = [
    { from: T0, to: T0 + 15 * MIN, on: true },
    { from: T0 + 15 * MIN, to: T0 + HOUR, on: false },
  ];
  const [hour] = dayModel({ points, grid }, slots, T0 + HOUR).hours;
  expect(hour.energy).toEqual({ grid: expect.closeTo(0.25, 6), batt: expect.closeTo(0.75, 6) });
});

it("marks time between known spans as unknown", () => {
  const grid = [
    { from: T0, to: T0 + 10 * MIN, on: true },
    { from: T0 + 30 * MIN, to: T0 + 40 * MIN, on: true },
  ];
  expect(dayModel({ points: [S(0), S(30)], grid }, slots, T0 + 70 * MIN).spans).toEqual([
    grid[0],
    { from: T0 + 10 * MIN, to: T0 + 30 * MIN, on: null },
    grid[1],
  ]);
});
