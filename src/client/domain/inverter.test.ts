import { createElement } from "preact";
import { renderToString as renderToStaticMarkup } from "preact-render-to-string";
import { describe, expect, it } from "vitest";
import type { DeviceSnapshot } from "../../shared/contract";
import { readAlarm } from "../../shared/locales/alarms";
import { OverviewTab } from "../features/inverter/OverviewTab";
import { PhasesTab } from "../features/inverter/PhasesTab";
import { activeAlerts } from "./alerts";
import { formatFor } from "./format";
import { readInverter, reporting } from "./inverter";

const now = 1_797_700_000;
const device = (points: Record<string, string>): DeviceSnapshot => ({
  sn: "test",
  type: "INVERTER",
  online: true,
  collectionTime: now - 60,
  dataList: Object.entries(points).map(([key, value]) => ({ key, value, unit: "" })),
});
const read = (points: Record<string, string>) => readInverter(device(points));

it("keeps the battery energy counters without treating their ratio as a diagnostic", () => {
  const dev = device({ TotalChargeEnergy: "118", TotalDischargeEnergy: "81" });
  expect(activeAlerts(dev, "uk")).toEqual([]);
  expect(readInverter(dev).battery).toMatchObject({ chargeTotal: 118, dischargeTotal: 81 });
});

describe("inverter phase readings", () => {
  it("uses the selected locale for numbers, units and known fault labels", () => {
    expect(formatFor("en").kwText(3210)).toBe("3.21\u00a0kW");
    expect(formatFor("uk").kwText(3210)).toBe("3,21\u00a0кВт");
    expect(readAlarm("F58 BMS communication fault", "en")).toEqual({
      code: "F58",
      known: true,
      title: "BMS communication lost",
    });
    expect(readAlarm("w99: Fan · slow", "en")).toEqual({ code: "W99", known: false, title: "Fan · slow" });
  });
  it("keeps negative power and prefers a measured zero over a fallback", () => {
    const m = read({
      GridPowerL1: "0",
      ExternalCT1Power: "240",
      ExternalCT2Power: "-510",
      InverterOutputPowerL2: "-231",
      LoadPowerL1: "200",
      LoadPowerL2: "100",
      LoadPhasePowerC: "-75",
    });
    expect(m.grid.phases.map((p) => p.w)).toEqual([0, -510, null]);
    expect(m.output.phases[1].w).toBe(-231);
    expect(m.load.phases[2].w).toBe(-75);
    expect(m.load.imbalancePct).toBeNull();
    const html = renderToStaticMarkup(createElement(PhasesTab, { model: m, offline: false }));
    expect(html).toContain("-0,23\u00a0кВт");
    expect(html).toContain("мінус — фаза віддає енергію в інвертор");
  });

  it("does not turn blank grid voltages into a known outage", () => {
    expect(read({ GridVoltageL1: "  ", GridVoltageL2: "N/A" }).grid.on).toBeNull();
    expect(read({ GridVoltageL1: "0" }).grid.on).toBe(false);
    expect(read({ GridVoltageL2: "218" }).grid.on).toBe(true);
  });

  it("shows individual readings, including zero and a missing phase, instead of an average", () => {
    const m = read({ GridVoltageL1: "218", GridVoltageL2: "0", GridFrequency: "50.04" });
    const html = renderToStaticMarkup(
      createElement(OverviewTab, { model: m, offline: false, alerts: [], resolvedCount: 0, now, onOpenLog() {} }),
    );
    const text = html.replace(/<[^>]*>/g, "").replaceAll("\u00a0", " ");
    expect(text).toContain("L1 218 ВL2 0 ВL3 —");
    expect(text).toContain("Є напруга · 50,04 Гц");
  });
});

describe("whether the inverter reports", () => {
  const dev = device({}),
    taken = dev.collectionTime,
    later = taken + 3600;
  const settled = { at: taken + 10, loading: false, failed: false };

  it("is live while its snapshot is fresh, also during a reload", () => {
    expect(reporting(dev, now, settled)).toBe("live");
    expect(reporting(dev, now, { ...settled, loading: true })).toBe("live");
  });
  it("is being checked when a snapshot that was fresh grew old in the background", () => {
    expect(reporting(dev, later, { ...settled, loading: true })).toBe("checking");
  });
  it("is offline once a try failed, or when the answer was old already", () => {
    expect(reporting(dev, later, settled)).toBe("offline");
    expect(reporting(dev, later, { ...settled, loading: true, failed: true })).toBe("offline");
    expect(reporting(dev, later, { at: later, loading: true, failed: false })).toBe("offline");
    expect(reporting({ ...dev, availability: { status: "offline" } }, now, settled)).toBe("offline");
  });
});
