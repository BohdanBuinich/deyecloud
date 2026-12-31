import { createElement } from "preact";
import { renderToString as renderToStaticMarkup } from "preact-render-to-string";
import { describe, expect, it } from "vitest";
import { NO_FORECAST, type Status } from "../../shared/contract";
import { PowerFlow } from "../features/now/PowerFlow";
import { nowState } from "./now";

const now = Date.parse("2026-12-19T15:00:00Z") / 1000;
const base = (
  reading: Partial<NonNullable<Status["reading"]>> = {},
  grid: Partial<Status["grid"]> = {},
  forecast: Partial<Status["forecast"]> = {},
): Status => ({
  reading: { observedAt: now - 120, soc: 60, battPower: 1500, usePower: 1500, gridPower: 0, gridV: 0, ...reading },
  grid: { on: false, since: now - 3600, ...grid },
  forecast: { ...NO_FORECAST, ...forecast },
  lowSoc: 20,
  alarms: { count: 1, fault: true },
  station: { name: null, address: null },
});

describe("what the Now screen says", () => {
  it("waits for a first reading rather than inventing one", () => {
    expect(nowState(null, now).kind).toBe("empty");
    expect(nowState({ ...base(), reading: null }, now).kind).toBe("empty");
  });

  it("on battery: tone, since, and the station's forecast", () => {
    const empty = { cutoffSoc: 10, from: now + 3 * 3600, to: now + 4 * 3600 };
    const s = nowState(base({}, {}, { empty }), now);
    expect(s).toMatchObject({
      kind: "live",
      tone: "batt",
      gridOn: false,
      since: now - 3600,
      forecast: { empty },
      alarms: { count: 1, fault: true },
    });
  });

  it("turns red below the operator's threshold", () => {
    expect(nowState(base({ soc: 15 }), now).tone).toBe("low");
    expect(nowState({ ...base({ soc: 15 }), lowSoc: 10 }, now).tone).toBe("batt");
  });

  it("trusts the measured grid voltage over the stored state", () => {
    const s = nowState(base({ gridV: 230, gridPower: 2000, battPower: -500 }, { on: false }), now);
    expect(s.gridOn).toBe(true);
    expect(s.tone).toBe("ok");
    expect(s.since).toBeNull(); // it is of the other state
  });

  it("off mains the battery gives what the building uses, whatever its own reading says", () => {
    expect(nowState(base({ usePower: 6880, battPower: 6930 }), now).battW).toBe(6880);
    expect(nowState(base({ usePower: 1600, battPower: 1590 }), now).battW).toBe(1600);
    expect(nowState(base({ usePower: 1600, battPower: null }), now).battW).toBe(1600);
    // Without a load, and on mains, its own reading stands.
    expect(nowState(base({ usePower: null, battPower: 1590 }), now).battW).toBe(1590);
    expect(nowState(base({ gridV: 230, usePower: 1600, battPower: 700 }, { on: true }), now).battW).toBe(700);
  });

  it("an old reading keeps the charge but claims nothing live", () => {
    const s = nowState(base({ observedAt: now - 3600 }, {}, { full: now + 600 }), now);
    expect(s).toMatchObject({ kind: "stale", soc: 60, loadW: null, battW: null, forecast: { full: null } });
  });

  it("does not draw zero consumption or claim a grid supply without readings", () => {
    const s = {
      ...nowState(base(), now),
      gridOn: null,
      gridW: null,
      battW: null,
      loadW: null,
      alarms: { count: 0, fault: false },
    };
    const html = renderToStaticMarkup(createElement(PowerFlow, { s, contact: "ok" }));
    expect(html).toContain("Стан мережі невідомий");
    expect(html).not.toContain("0,0 кВт");
    expect(html).not.toContain("Мережа живить будинок");
  });
});
