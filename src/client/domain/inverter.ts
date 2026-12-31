/* One typed picture of the inverter from Deye's raw measure points. The screens read
   this model and never a Deye key: the key names, their fallbacks and their signs
   live here, in one tested place. */
import type { DeviceSnapshot } from "../../shared/contract";
import { batteryChannels, groupDevice, inverterType, type DGroup } from "./measurePoints";
import {
  channelCurrentKey,
  gridVoltageKey,
  LOAD_PHASES,
  loadPhaseKey,
  PHASES,
  POINT,
  readMeasures,
  type Measures,
  type PhaseName,
} from "../../shared/measures";
import { GRID_ON_V } from "../../shared/power";
import { STALE_AFTER_S } from "../../shared/freshness";
import { APP_LOCALE, type AppLocale } from "../../shared/locales/config";

/** The first of several keys that this inverter model reports. */
const pick = (r: Measures, ...keys: string[]) => {
  for (const k of keys) {
    const v = r(k);
    if (v != null) return v;
  }
  return null;
};

/** One phase. Power keeps Deye's sign: on the grid + is import, on the inverter
 *  output − means the phase pushes energy back into the inverter. */
export interface Phase {
  name: PhaseName;
  v: number | null;
  a: number | null;
  w: number | null;
}
interface Channel {
  n: number;
  a: number | null;
  w: number | null;
}

export interface InverterModel {
  sn: string;
  model: string; // "Three-phase hybrid inverter"
  ratedW: number | null;
  collectedAt: number;
  alarmsKnown: boolean;
  /** `hz` is null unless the grid is on and its frequency is known. */
  grid: { on: boolean | null; hz: number | null; phases: Phase[]; importToday: number | null };
  load: {
    totalW: number | null;
    loadShare: number | null;
    phases: Phase[];
    imbalancePct: number | null;
    today: number | null;
  };
  output: { totalW: number | null; phases: Phase[] };
  battery: {
    soc: number | null;
    w: number | null;
    v: number | null;
    a: number | null;
    tempC: number | null;
    bmsV: [number, number] | null;
    ratedAh: number | null;
    channels: Channel[];
    chargeToday: number | null;
    dischargeToday: number | null;
    chargeTotal: number | null;
    dischargeTotal: number | null;
  };
  inverterTempC: number | null;
  groups: DGroup[];
}

/** The part of the largest value that separates it from the smallest, %. */
export function spreadPct(values: number[]): number {
  const max = Math.max(...values);
  return max > 0 ? ((max - Math.min(...values)) / max) * 100 : 0;
}

const OUT_V = ["ACVoltageRUA", "ACVoltageSVB", "ACVoltageTWC"];
const OUT_A = ["ACCurrentRUA", "ACCurrentSVB", "ACCurrentTWC"];

/** live: reporting, with a fresh snapshot · checking: the snapshot was fresh when it came and
 *  has only grown old since, and a newer one is on its way · offline: not reporting. */
export type Reporting = "live" | "checking" | "offline";

export function reporting(
  dev: DeviceSnapshot,
  now: number,
  { at, loading, failed }: { at?: number; loading: boolean; failed: boolean },
): Reporting {
  if (dev.availability?.status === "offline") return "offline";
  const freshAt = (time: number) => time - dev.collectionTime < STALE_AFTER_S;
  if (freshAt(now)) return "live";
  return loading && !failed && at != null && freshAt(at) ? "checking" : "offline";
}

export function readInverter(dev: DeviceSnapshot, locale: AppLocale = APP_LOCALE): InverterModel {
  const r = readMeasures(dev.dataList);
  const gridPhases = PHASES.map((name, i): Phase => ({
    name,
    v: r(gridVoltageKey(name)),
    a: r(`GridCurrent${name}`),
    w: pick(r, `GridPower${name}`, `ExternalCT${i + 1}Power`),
  }));
  const volts = gridPhases.map((p) => p.v).filter((v) => v != null);
  const gridOn = volts.length ? volts.some((v) => v >= GRID_ON_V) : null;
  const hz = r(POINT.gridFrequency);
  const loadPhases = PHASES.map((name, i): Phase => ({
    name,
    v: r(`LoadVoltage${name}`),
    a: null,
    w: pick(r, `LoadPower${name}`, loadPhaseKey(LOAD_PHASES[i])),
  }));
  const loadW = loadPhases.map((p) => p.w).filter((w) => w != null);
  const loadTotal = pick(r, POINT.loadPower, "TotalLoadPower");
  const ratedW = r(POINT.ratedPower);
  const bmsLo = r("BMSDisChargeVoltage"),
    bmsHi = r(POINT.batteryChargeVoltage);
  const loaded = loadW.length === PHASES.length && loadW.every((w) => w >= 0) && loadW.some((w) => w > 0);
  return {
    sn: dev.sn,
    model: inverterType(dev.type, locale),
    ratedW,
    collectedAt: dev.collectionTime,
    alarmsKnown: dev.alarms != null,
    grid: {
      on: gridOn,
      hz: gridOn && hz != null && hz > 0 ? hz : null,
      phases: gridPhases,
      importToday: r("DailyEnergyPurchased"),
    },
    load: {
      totalW: loadTotal,
      loadShare: loadTotal != null && ratedW ? loadTotal / ratedW : null,
      phases: loadPhases,
      imbalancePct: loaded ? Math.round(spreadPct(loadW)) : null,
      today: r("DailyConsumption"),
    },
    output: {
      totalW: r(POINT.outputPower),
      phases: PHASES.map((name, i): Phase => ({
        name,
        v: r(OUT_V[i]),
        a: r(OUT_A[i]),
        w: r(`InverterOutputPower${name}`),
      })),
    },
    battery: {
      soc: r(POINT.soc),
      w: r(POINT.batteryPower),
      v: r(POINT.batteryVoltage),
      a: pick(r, "BatteryTotalCurrent", "BMSCurrent", "BatteryCurrent"),
      tempC: r(POINT.batteryTemperature),
      bmsV: bmsLo != null && bmsHi != null ? [bmsLo, bmsHi] : null,
      ratedAh: r(POINT.batteryCapacity),
      channels: (dev.battChannelsActive ?? batteryChannels(dev.dataList)).map((n) => ({
        n,
        a: r(channelCurrentKey(n)),
        w: r(`BatteryPower${n}`),
      })),
      chargeToday: r("DailyChargingEnergy"),
      dischargeToday: r("DailyDischargingEnergy"),
      chargeTotal: r("TotalChargeEnergy"),
      dischargeTotal: r("TotalDischargeEnergy"),
    },
    inverterTempC: r(POINT.inverterTemperature),
    groups: groupDevice(dev.dataList, locale),
  };
}

/** The inverter's temperatures (°C) from which it is warm, hot, and dangerously hot. */
export const HEAT_C = { warm: 45, hot: 60, critical: 75 } as const;
export const heat = (c: number): "ok" | "warm" | "hot" => (c >= HEAT_C.hot ? "hot" : c >= HEAT_C.warm ? "warm" : "ok");
