import { describe, expect, it } from "vitest";
import type { LiveMessage, Status } from "../../api/endpoints";
import { reduceLive, type LiveState } from "../liveState";

const point = (ts: number, use_power = 1000) => ({ ts, use_power, grid_power: null, batt_power: null, soc: null, grid_v: null });
const status = (soc: number): Status => ({ serverTime: 0,
  reading: { observedAt: 1, soc, socKnown: true, battPower: 0, usePower: 0 }, power: { at: 1, on: true, since: 0, sinceSoc: null, avgBattW: null, fault: false, alerts: 0 },
  battery: { capKwh: null, floorSoc: null }, lowSoc: 20, station: { name: null, address: null },
});
const totals = { use: 1, buy: null, charge: null, discharge: null };
const day = (date: string, points = [point(60), point(120)]) => ({ date, points, grid: [{ from: 60, to: 180, on: true }], totals });
const held: LiveState = { status: status(50), day: day("2026-12-20") };

describe("reduceLive", () => {
  it("snapshot replaces", () => {
    const next = reduceLive(held, { type: "snapshot", build: "b1", status: status(60), day: day("2026-12-20", [point(600)]) });
    expect(next).toEqual({ state: { status: status(60), day: day("2026-12-20", [point(600)]) }, resync: false });
  });

  it("tick appends and replaces same ts", () => {
    const msg: LiveMessage = { type: "tick", status: status(55), date: "2026-12-20", points: [point(120, 1500), point(180)],
      grid: [{ from: 60, to: 240, on: false }], totals: { ...totals, use: 2 } };
    const { state, resync } = reduceLive(held, msg);
    expect(resync).toBe(false);
    expect(state.status).toEqual(status(55));
    expect(state.day).toEqual({ date: "2026-12-20", points: [point(60), point(120, 1500), point(180)], grid: msg.grid, totals: msg.totals });
  });

  it("tick with a late sample drops the held points it replaces", () => {
    const msg: LiveMessage = { type: "tick", status: status(55), date: "2026-12-20", points: [point(90), point(120)], grid: [], totals };
    expect(reduceLive(held, msg).state.day?.points).toEqual([point(60), point(90), point(120)]);
  });

  it("tick with new date requests resync", () => {
    const msg: LiveMessage = { type: "tick", status: status(40), date: "2026-12-21", points: [point(90_000)], grid: [], totals: null };
    const { state, resync } = reduceLive(held, msg);
    expect(resync).toBe(true);
    expect(state).toEqual({ status: status(40), day: held.day });
    expect(reduceLive({ status: null, day: null }, msg).resync).toBe(true);
  });

  it("day replaces", () => {
    const next = reduceLive(held, { type: "day", status: status(50), day: day("2026-12-20", []) });
    expect(next.state.day?.points).toEqual([]);
    expect(next.resync).toBe(false);
  });
});
