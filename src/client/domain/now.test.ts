import { createElement } from "preact";
import { renderToString as renderToStaticMarkup } from "preact-render-to-string";
import { describe, expect, it } from "vitest";
import type { Status } from "../../shared/contract";
import { PowerFlow } from "../features/now/PowerFlow";
import { nowState } from "./now";

const now = Date.parse("2026-12-19T15:00:00Z") / 1000;
const base = (reading: Partial<NonNullable<Status["reading"]>> = {}, power: Partial<Status["power"]> = {}, battery: Partial<Status["battery"]> = {}): Status => ({
  reading: { observedAt: now - 120, soc: 60, battPower: 1500, usePower: 1500, gridPower: 0, gridV: 0, ...reading },
  power: { at: now, on: false, since: now - 3600, sinceSoc: 80, avgBattW: 1500, highBattW: 1500, fault: false, alerts: 0, ...power },
  battery: { capKwh: 10, cutoffSoc: 10, cutoffFrom: "default", ...battery },
  lowSoc: 20,
  station: { name: null, address: null },
});

describe("what the Now screen says", () => {
  it("waits for a first reading rather than inventing one", () => {
    expect(nowState(null, now).kind).toBe("empty");
    expect(nowState({ ...base(), reading: null }, now).kind).toBe("empty");
  });

  it("on battery: tone, since, and when the charge reaches the cutoff", () => {
    const s = nowState(base(), now);
    expect(s).toMatchObject({ kind: "live", tone: "batt", gridOn: false, since: now - 3600, sinceSoc: 80, cutoffSoc: 10 });
    // (60 − 10) % of 10 kWh = 5 kWh at 1.5 kW ≈ 3.33 h
    expect(s.forecast.empty!.to.hours).toBeCloseTo(3.33, 1);
  });

  it("counts down to the station's cutoff and gives a range at a higher recent draw", () => {
    const s = nowState(base({}, { highBattW: 2500 }, { cutoffSoc: 20, cutoffFrom: "deye" }), now);
    expect(s.cutoffSoc).toBe(20);
    expect(s.forecast.empty!.from.hours).toBeCloseTo(1.6, 1);  // 4 kWh at 2.5 kW
    expect(s.forecast.empty!.to.hours).toBeCloseTo(2.67, 1);   // 4 kWh at 1.5 kW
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
    const html = renderToStaticMarkup(createElement(PowerFlow, { s, checking: false }));
    expect(html).toContain("Стан мережі невідомий");
    expect(html).not.toContain("0,0 кВт");
    expect(html).not.toContain("Мережа живить будинок");
  });
});
