/* One typed picture of the inverter from Deye's raw measure points. The screens read
   this model and never a Deye key: the key names, their fallbacks and their signs
   live here, in one tested place. */
import type { Device } from "../api/endpoints";
import type { DeviceData } from "../../shared/deviceTypes";
import { batteryChannels, groupDevice, inverterType, type DGroup } from "../../shared/device";
import { GRID_ON_V } from "../../shared/power";
import { STALE_AFTER_S } from "../../shared/freshness";
import { APP_LOCALE, type AppLocale } from "../../shared/locales/config";

export type Reader = (key: string) => number | null;

export function reader(list: DeviceData[]): Reader {
  const m = new Map(list.map((d) => [d.key, d.value]));
  return (key) => {
    const v = m.get(key);
    if (v == null || String(v).trim() === "") return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };
}

/** The first of several keys that this inverter model reports. */
export const pick = (r: Reader, ...keys: string[]) => {
  for (const k of keys) { const v = r(k); if (v != null) return v; }
  return null;
};

/** One phase. Power keeps Deye's sign: on the grid + is import, on the inverter
 *  output − means the phase pushes energy back into the inverter. */
export interface Phase { name: "L1" | "L2" | "L3"; v: number | null; a: number | null; w: number | null }
export interface Channel { n: number; a: number | null; w: number | null }

export interface InverterModel {
  sn: string;
  model: string;               // "Трифазний гібридний інвертор"
  ratedW: number | null;
  collectedAt: number;
  live: boolean;               // reporting, and the snapshot is fresh
  alarmsKnown: boolean;
  grid: { on: boolean | null; hz: number | null; totalW: number | null; phases: Phase[]; importToday: number | null; importTotal: number | null };
  load: { totalW: number | null; loadShare: number | null; phases: Phase[]; imbalancePct: number | null; today: number | null; total: number | null };
  output: { totalW: number | null; phases: Phase[] };
  battery: {
    soc: number | null; w: number | null; v: number | null; a: number | null; tempC: number | null;
    bmsV: [number, number] | null; ratedAh: number | null; channels: Channel[];
    chargeToday: number | null; dischargeToday: number | null; chargeTotal: number | null; dischargeTotal: number | null;
  };
  inverterTempC: number | null;
  groups: DGroup[];
}

const PH = [1, 2, 3] as const;
const name = (i: 1 | 2 | 3): Phase["name"] => `L${i}` as const;
const ABC = ["A", "B", "C"];
const OUT_V = ["ACVoltageRUA", "ACVoltageSVB", "ACVoltageTWC"];
const OUT_A = ["ACCurrentRUA", "ACCurrentSVB", "ACCurrentTWC"];

export function readInverter(dev: Device, now: number, locale: AppLocale = APP_LOCALE): InverterModel {
  const r = reader(dev.dataList);
  const gridPhases = PH.map((i): Phase => ({ name: name(i), v: r(`GridVoltageL${i}`), a: r(`GridCurrentL${i}`), w: pick(r, `GridPowerL${i}`, `ExternalCT${i}Power`) }));
  const volts = gridPhases.map((p) => p.v).filter((v): v is number => v != null);
  const loadPhases = PH.map((i, k): Phase => ({ name: name(i), v: r(`LoadVoltageL${i}`), a: null, w: pick(r, `LoadPowerL${i}`, `LoadPhasePower${ABC[k]}`) }));
  const loadW = loadPhases.map((p) => p.w).filter((w): w is number => w != null);
  const loadTotal = pick(r, "TotalConsumptionPower", "TotalLoadPower");
  const ratedW = r("RatedPower");
  const bmsLo = r("BMSDisChargeVoltage"), bmsHi = r("BMSChargeVoltage");
  const maxLoad = loadW.length === 3 && loadW.every((w) => w >= 0) ? Math.max(...loadW) : 0;
  return {
    sn: dev.sn,
    model: inverterType(dev.type, locale),
    ratedW,
    collectedAt: dev.collectionTime,
    live: dev.availability?.status !== "offline" && now - dev.collectionTime < STALE_AFTER_S,
    alarmsKnown: dev.alarms != null,
    grid: {
      on: volts.length ? volts.some((v) => v >= GRID_ON_V) : null,
      hz: r("GridFrequency"),
      totalW: r("TotalGridPower"),
      phases: gridPhases,
      importToday: r("DailyEnergyPurchased"),
      importTotal: r("TotalEnergyBuy"),
    },
    load: {
      totalW: loadTotal,
      loadShare: loadTotal != null && ratedW ? loadTotal / ratedW : null,
      phases: loadPhases,
      imbalancePct: maxLoad > 0 ? Math.round(((maxLoad - Math.min(...loadW)) / maxLoad) * 100) : null,
      today: r("DailyConsumption"),
      total: r("TotalConsumption"),
    },
    output: {
      totalW: r("TotalInverterOutputPower"),
      phases: PH.map((i, k): Phase => ({ name: name(i), v: r(OUT_V[k]), a: r(OUT_A[k]), w: r(`InverterOutputPowerL${i}`) })),
    },
    battery: {
      soc: r("SOC"),
      w: r("BatteryPower"),
      v: r("BatteryVoltage"),
      a: pick(r, "BatteryTotalCurrent", "BMSCurrent", "BatteryCurrent"),
      tempC: r("Temperature- Battery"),
      bmsV: bmsLo != null && bmsHi != null ? [bmsLo, bmsHi] : null,
      ratedAh: r("BatteryRatedCapacity"),
      channels: (dev.battChannelsActive ?? batteryChannels(dev.dataList)).map((n) => ({ n, a: r(`BatteryCurrent${n}`), w: r(`BatteryPower${n}`) })),
      chargeToday: r("DailyChargingEnergy"),
      dischargeToday: r("DailyDischargingEnergy"),
      chargeTotal: r("TotalChargeEnergy"),
      dischargeTotal: r("TotalDischargeEnergy"),
    },
    inverterTempC: r("AC Temperature"),
    groups: groupDevice(dev.dataList, locale),
  };
}

/** Battery power in words: "розряд", "заряд" or "очікування" (below 30 W). */
export const battMode = (w: number | null): "discharge" | "charge" | "idle" | null =>
  w == null ? null : w > 30 ? "discharge" : w < -30 ? "charge" : "idle";

/** Inverter heat band. */
export const heat = (c: number): "ok" | "warm" | "hot" => (c >= 60 ? "hot" : c >= 45 ? "warm" : "ok");
