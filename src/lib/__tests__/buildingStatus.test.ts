import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BuildingHomeView } from "../../components/BuildingHomeView";
import type { Latest } from "../api";
import { formatBuildingTime, getBuildingStatus } from "../buildingStatus";
import { selectLocale } from "../../locales/config";
import { shellCatalog } from "../../locales/shell";

const now = Date.parse("2026-12-19T16:30:00Z") / 1000;
const reading = { soc: 42, socKnown: true, battPower: 350, usePower: 1200, observedAt: now - 60 };

describe("building status", () => {
  it("shows the observed battery and load while the source reading is current", () => {
    expect(getBuildingStatus(reading, now)).toEqual({
      freshness: "current", observedAt: now - 60, charge: 42, flow: "discharging", loadW: 1200,
    });
  });

  it("shows a real zero but rejects missing, legacy, or out-of-range SOC", () => {
    expect(getBuildingStatus({ ...reading, soc: 0 }, now).charge).toBe(0);
    expect(getBuildingStatus({ ...reading, socKnown: false, soc: 0 }, now).charge).toBeNull();
    expect(getBuildingStatus({ ...reading, socKnown: undefined }, now).charge).toBeNull();
    expect(getBuildingStatus({ ...reading, soc: 101 }, now).charge).toBeNull();
  });

  it("keeps a timestamped stale charge without passing along live load or flow", () => {
    expect(getBuildingStatus({ ...reading, observedAt: now - 3600 }, now)).toEqual({
      freshness: "stale", observedAt: now - 3600, charge: 42, flow: null, loadW: null,
    });
  });

  it("rejects readings without a usable source timestamp", () => {
    for (const observedAt of [undefined, null, 0, now + 600]) {
      expect(getBuildingStatus({ ...reading, observedAt }, now)).toEqual({
        freshness: "unavailable", observedAt: null, charge: null, flow: null, loadW: null,
      });
    }
    expect(getBuildingStatus(null, now).freshness).toBe("unavailable");
  });

  it("describes clear charging direction and leaves idle direction unspecified", () => {
    expect(getBuildingStatus({ ...reading, battPower: -300 }, now).flow).toBe("charging");
    expect(getBuildingStatus({ ...reading, battPower: 0 }, now).flow).toBeNull();
  });

  it("uses Kyiv time for the actual Deye observation in winter and summer", () => {
    expect(formatBuildingTime(now)).toContain("18:30");
    expect(formatBuildingTime(Date.parse("2026-07-19T16:30:00Z") / 1000)).toContain("19:30");
  });
});

describe("Ukrainian building screen", () => {
  it("renders a real zero and withholds current flow during a connection failure", () => {
    const latest = { ...reading, observedAt: Date.now() / 1000 - 60, soc: 0 } as Latest;
    const render = (offline: boolean) => renderToStaticMarkup(createElement(BuildingHomeView, { latest, offline, onDevice() {} }));
    expect(render(false)).toMatch(/>0<span[^>]*>%<\/span>/);
    expect(render(false)).toContain("Розряджається");
    expect(render(true)).toContain("Останній відомий заряд");
    expect(render(true)).not.toContain("Розряджається");
  });
});

describe("application locale", () => {
  it("uses Ukrainian for missing, retired, and unsupported language selections", () => {
    expect(selectLocale(undefined)).toBe("uk");
    expect(selectLocale("en")).toBe("uk");
    expect(selectLocale("th")).toBe("uk");
    expect(selectLocale("ru")).toBe("uk");
    expect(shellCatalog.uk.auth.invalidPin(5)).toContain("5 с");
    expect(Object.keys(shellCatalog)).toEqual(["uk"]);
  });
});
