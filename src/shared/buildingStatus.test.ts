import { describe, expect, it } from "vitest";
import { getBuildingStatus } from "./buildingStatus";
import { selectLocale } from "./locales/config";
import { shellCatalog } from "./locales/shell";

const now = Date.parse("2026-12-19T16:30:00Z") / 1000;
const reading = { soc: 42, battPower: 350, usePower: 1200, gridPower: null, gridV: null, observedAt: now - 60 };

describe("building status", () => {
  it("shows the observed battery and load while the source reading is current", () => {
    expect(getBuildingStatus(reading, now)).toEqual({
      freshness: "current",
      observedAt: now - 60,
      charge: 42,
      gridOn: false,
      flow: "discharging",
      loadW: 1200,
    });
  });

  it("shows a real zero but no missing or impossible charge", () => {
    expect(getBuildingStatus({ ...reading, soc: 0 }, now).charge).toBe(0);
    expect(getBuildingStatus({ ...reading, soc: null }, now).charge).toBeNull();
    expect(getBuildingStatus({ ...reading, soc: 101 }, now).charge).toBeNull();
  });

  it("keeps a timestamped stale charge without passing along live load or flow", () => {
    expect(getBuildingStatus({ ...reading, observedAt: now - 3600 }, now)).toEqual({
      freshness: "stale",
      observedAt: now - 3600,
      charge: 42,
      gridOn: null,
      flow: null,
      loadW: null,
    });
  });

  it("rejects readings without a usable source timestamp", () => {
    for (const observedAt of [0, now + 600]) {
      expect(getBuildingStatus({ ...reading, observedAt }, now)).toEqual({
        freshness: "unavailable",
        observedAt: null,
        charge: null,
        gridOn: null,
        flow: null,
        loadW: null,
      });
    }
    expect(getBuildingStatus(null, now).freshness).toBe("unavailable");
  });

  it("describes clear charging direction and leaves idle direction unspecified", () => {
    expect(getBuildingStatus({ ...reading, battPower: -300 }, now).flow).toBe("charging");
    expect(getBuildingStatus({ ...reading, battPower: 0 }, now).flow).toBeNull();
    expect(getBuildingStatus({ ...reading, battPower: null }, now).flow).toBeNull();
  });
});

describe("application locale", () => {
  it("uses Ukrainian for missing, retired, and unsupported language selections", () => {
    expect(selectLocale(undefined)).toBe("uk");
    expect(selectLocale("en")).toBe("en");
    expect(selectLocale("th")).toBe("uk");
    expect(selectLocale("ru")).toBe("uk");
    expect(shellCatalog.en.app.name).toBe("Building Power");
  });
});
