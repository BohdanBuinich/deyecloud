import { describe, expect, it } from "vitest";
import { dayRequest, mergeDay, type LiveDay } from "../liveDay";

const point = (ts: number, use_power = 1000) => ({ ts, use_power, grid_power: null, batt_power: null, soc: null });
const held: LiveDay = { date: "2026-12-19", rev: "0", points: [point(60), point(180), point(300)], totals: { use: 1, buy: null, charge: null, discharge: null } };

describe("today's samples kept by the page", () => {
  it("asks for the samples from its newest one, or for the whole day", () => {
    expect(dayRequest(held, "2026-12-19")).toEqual({ date: "2026-12-19", after: 300, rev: "0" });
    expect(dayRequest(held, "2026-12-20")).toEqual({ date: "2026-12-20" });
    expect(dayRequest({ ...held, points: [] }, "2026-12-19")).toEqual({ date: "2026-12-19" });
    expect(dayRequest(null, "2026-12-19")).toEqual({ date: "2026-12-19" });
  });

  it("replaces the resent newest sample and appends the new ones", () => {
    const next = mergeDay(held, { date: held.date, rev: "0", full: false, points: [point(300, 1200), point(420)], totals: { use: 2, buy: null, charge: null, discharge: null } });
    expect(next.points).toEqual([point(60), point(180), point(300, 1200), point(420)]);
    expect(next.totals?.use).toBe(2);
    expect(mergeDay(held, { ...held, full: false, points: [] }).points).toEqual(held.points);
  });

  it("starts over on a full answer or another day", () => {
    expect(mergeDay(held, { date: held.date, rev: "1", full: true, points: [point(120)], totals: null })).toEqual({ date: held.date, rev: "1", points: [point(120)], totals: null });
    expect(mergeDay(held, { date: "2026-12-20", rev: "0", full: false, points: [point(90_000)], totals: null }).points).toEqual([point(90_000)]);
  });
});
