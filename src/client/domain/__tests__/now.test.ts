import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { nowState } from "../now";
import type { Status as BuildingStatusResponse } from "../../api/endpoints";
import { PowerFlow } from "../../features/now/PowerFlow";

const now = Date.parse("2026-12-19T15:00:00Z") / 1000;
const base = (over: Partial<BuildingStatusResponse["reading"]> = {}, power: Partial<NonNullable<BuildingStatusResponse["power"]>> = {}): BuildingStatusResponse => ({ serverTime: 0,
  reading: { observedAt: now - 120, soc: 60, socKnown: true, battPower: 1500, usePower: 1500, gridPower: 0, gridV: 0, ...over },
  power: { at: now, on: false, since: now - 3600, sinceSoc: 80, avgBattW: 1500, fault: false, alerts: 0, ...power },
  battery: { capKwh: 10, floorSoc: 10 },
  lowSoc: 20,
  station: { name: null, address: null },
});

describe("what the Now screen says", () => {
  it("waits for a first reading rather than inventing one", () => {
    expect(nowState(null, now).kind).toBe("empty");
    expect(nowState({ ...base(), reading: null }, now).kind).toBe("empty");
  });

  it("on battery: tone, since, and when the battery runs out at the recent draw", () => {
    const s = nowState(base(), now);
    expect(s).toMatchObject({ kind: "live", tone: "batt", gridOn: false, since: now - 3600, sinceSoc: 80 });
    // (60 − 10) % of 10 kWh = 5 kWh at 1.5 kW ≈ 3.33 h
    expect(s.forecast.empty!.hours).toBeCloseTo(3.33, 1);
  });

  it("turns red below the operator's threshold", () => {
    expect(nowState(base({ soc: 15 }), now).tone).toBe("low");
    expect(nowState({ ...base({ soc: 15 }), lowSoc: 10 }, now).tone).toBe("batt");
  });

  it("trusts the measured grid voltage over the stored summary", () => {
    const s = nowState(base({ gridV: 230, gridPower: 2000, battPower: -500 }, { on: false }), now);
    expect(s.gridOn).toBe(true);
    expect(s.tone).toBe("ok");
    expect(s.since).toBeNull(); // the summary's "since" describes the other state
  });

  it("an old reading keeps the charge but claims nothing live", () => {
    const s = nowState(base({ observedAt: now - 3600 }), now);
    expect(s).toMatchObject({ kind: "stale", soc: 60, loadW: null, battW: null, forecast: {} });
  });

  it("does not draw zero consumption or claim a grid supply without readings", () => {
    const s = { ...nowState(base(), now), gridOn: null, gridW: null, battW: null, loadW: null };
    const html = renderToStaticMarkup(createElement(PowerFlow, { s }));
    expect(html).toContain("Стан мережі невідомий");
    expect(html).not.toContain("0,0 кВт");
    expect(html).not.toContain("Мережа живить будинок");
  });
});
