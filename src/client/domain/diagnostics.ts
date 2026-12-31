/* Our own checks over one inverter snapshot, next to Deye's alarms. Each check looks at
   one thing and says nothing when it is healthy or when it lacks what it judges by.

   What is normal for the site is given, never inferred from the snapshot being judged: on
   a 230 V site where every phase sags to 200 V, a "nearest standard" would declare the
   brownout healthy. Without a configured nominal only the phases are compared with each
   other. */
import type { DeviceSnapshot } from "../../shared/contract";
import { APP_LOCALE, localeSettings, localized, type AppLocale } from "../../shared/locales/config";
import {
  channelCurrentKey,
  gridVoltageKey,
  LOAD_PHASES,
  loadPhaseKey,
  PHASES,
  POINT,
  readMeasures,
  type Measures,
} from "../../shared/measures";
import { diagnosticsCatalog } from "../i18n/diagnostics";
import { HEAT_C, spreadPct } from "./inverter";

interface Insight {
  tone: "info" | "warn";
  title: string;
  detail: string;
}

interface Inspection {
  read: Measures;
  nominal: { v?: number; hz?: number };
  /** Battery channels that have ever carried current. A `BatteryCurrentN` that never has is
   *  a placeholder of the inverter model, not a tripped pack. */
  channels: number[];
  copy: (typeof diagnosticsCatalog)[AppLocale];
  /** Whole and one-decimal numbers. */
  whole: (n: number) => string;
  tenths: (n: number) => string;
}

type Check = (inspection: Inspection) => Insight | null;

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
const about = (...sentences: string[]) => sentences.join(" ");

/** How far the phases of the load may differ (%), and what the busiest may carry of its share. */
const LOAD_SPREAD_PCT = { note: 40, warn: 65 } as const;
const PHASE_SHARE = { note: 0.5, warn: 0.8 } as const;

/** Imbalance matters only against what a phase can carry, a third of the inverter's rating:
 *  a 1.5 kW air conditioner on a 4 kW phase is normal life. */
const phaseLoad: Check = ({ read, copy, whole }) => {
  const loads = LOAD_PHASES.map((phase) => read(loadPhaseKey(phase)))
    .filter((w) => w != null)
    .map(Math.abs);
  const rated = read(POINT.ratedPower) ?? 0;
  if (loads.length < LOAD_PHASES.length || rated <= 0) return null;
  const highest = Math.max(...loads),
    stress = highest / (rated / LOAD_PHASES.length),
    spread = spreadPct(loads);
  if (spread < LOAD_SPREAD_PCT.note || stress < PHASE_SHARE.note) return null;
  return {
    tone: spread >= LOAD_SPREAD_PCT.warn && stress >= PHASE_SHARE.warn ? "warn" : "info",
    title: copy.phaseImbalance(Math.round(spread)),
    detail: about(
      copy.highestPhase(LOAD_PHASES[loads.indexOf(highest)], whole(highest), Math.round((highest / sum(loads)) * 100)) +
        copy.lowestPhase(whole(Math.min(...loads))),
      LOAD_PHASES.map((phase, i) => copy.phaseLoad(phase, whole(loads[i]))).join(" · "),
      copy.unevenLoadDetail,
    ),
  };
};

/** A channel is idle under IDLE_A, or under IDLE_SHARE of the busiest one's current, which
 *  tells nothing itself under WORKING_A. */
const IDLE_A = 0.5,
  IDLE_SHARE = 0.15,
  WORKING_A = 2;

const idleChannels: Check = ({ read, channels, copy, tenths }) => {
  const currents = channels.flatMap((n) => {
    const amps = read(channelCurrentKey(n));
    return amps == null ? [] : [{ n, amps }];
  });
  const highest = Math.max(0, ...currents.map(({ amps }) => Math.abs(amps)));
  const idle = currents.filter(({ amps }) => Math.abs(amps) < Math.max(IDLE_A, highest * IDLE_SHARE));
  if (currents.length < 2 || highest < WORKING_A || !idle.length) return null;
  return {
    tone: "warn",
    title: copy.idleChannels(idle.map(({ n }) => n).join(", ")),
    detail: about(
      copy.channelDetail(
        currents.map(({ n, amps }) => copy.batteryChannel(n, tenths(amps))).join(" · "),
        tenths(highest),
      ),
      copy.idleChannelCauses,
      copy.idleChannelEffects,
    ),
  };
};

/** The inverter's output, % of its rating. */
const HIGH_LOAD_PCT = { note: 85, warn: 95 } as const;

const inverterLoad: Check = ({ read, copy, whole }) => {
  const rated = read(POINT.ratedPower) ?? 0,
    output = read(POINT.outputPower) ?? 0;
  const share = rated > 0 ? (output / rated) * 100 : 0;
  if (share < HIGH_LOAD_PCT.note) return null;
  return {
    tone: share >= HIGH_LOAD_PCT.warn ? "warn" : "info",
    title: copy.highLoad(Math.round(share)),
    detail: copy.highLoadDetail(whole(output), whole(rated)),
  };
};

/** Below this a phase is off, not low. */
const PHASE_LIVE_V = 50;
/** ±10 %, the band virtually every grid code uses. */
const TOLERANCE_V = 0.1;
/** ±1 %: ±0.5 Hz on a 50 Hz grid. */
const TOLERANCE_HZ = 0.01;

const liveVolts = (read: Measures) =>
  PHASES.map((name) => ({ name, volts: read(gridVoltageKey(name)) ?? 0 })).filter(({ volts }) => volts > PHASE_LIVE_V);
const listVolts = (phases: { name: string; volts: number }[], tenths: Inspection["tenths"]) =>
  phases.map(({ name, volts }) => `${name} ${tenths(volts)} V`).join(" · ");

const gridVoltage: Check = ({ read, nominal: { v }, copy, tenths }) => {
  if (!v) return null;
  const low = v * (1 - TOLERANCE_V),
    high = v * (1 + TOLERANCE_V);
  const outside = liveVolts(read).filter(({ volts }) => volts < low || volts > high);
  if (!outside.length) return null;
  return {
    tone: "warn",
    title: copy.gridVoltageOutOfRange,
    detail: about(
      listVolts(outside, tenths) +
        copy.gridVoltageRange(Math.round(low), Math.round(high), v, Math.round(TOLERANCE_V * 100)),
      copy.repeatedVoltage,
    ),
  };
};

/** Healthy three-phase supplies sit well inside it. */
const VOLTAGE_SPREAD_PCT = 6;

const voltageSpread: Check = ({ read, copy, tenths }) => {
  const phases = liveVolts(read),
    spread = spreadPct(phases.map(({ volts }) => volts));
  if (phases.length < PHASES.length || spread < VOLTAGE_SPREAD_PCT) return null;
  return {
    tone: "warn",
    title: copy.voltageSpread(Math.round(spread)),
    detail: about(listVolts(phases, tenths), copy.voltageSpreadDetail),
  };
};

const gridFrequency: Check = ({ read, nominal: { hz }, copy }) => {
  const measured = read(POINT.gridFrequency) ?? read("ACOutputFrequencyR") ?? 0;
  if (!hz || measured <= 0 || Math.abs(measured - hz) <= hz * TOLERANCE_HZ) return null;
  return {
    tone: "warn",
    title: copy.gridFrequency(measured.toFixed(2)),
    detail: copy.frequencyRange(hz.toFixed(2), (hz * TOLERANCE_HZ).toFixed(2)),
  };
};

const inverterTemperature: Check = ({ read, copy, tenths }) => {
  const celsius = read(POINT.inverterTemperature);
  if (celsius == null || celsius < HEAT_C.hot) return null;
  const critical = celsius >= HEAT_C.critical;
  return {
    tone: critical ? "warn" : "info",
    title: copy.hotInverter(tenths(celsius)),
    detail: critical ? copy.criticalInverter : copy.warmInverter,
  };
};

/** Between these a battery charges and ages normally. */
const BATTERY_C = { cold: 5, hot: 45 } as const;

const batteryTemperature: Check = ({ read, copy, tenths }) => {
  const celsius = read(POINT.batteryTemperature);
  if (celsius == null || (celsius > BATTERY_C.cold && celsius < BATTERY_C.hot)) return null;
  return {
    tone: "warn",
    title: copy.batteryTemperature(tenths(celsius)),
    detail: celsius >= BATTERY_C.hot ? copy.hotBattery : copy.coldBattery,
  };
};

/** Strings are compared from this voltage each and this power together, when they differ this much. */
const SOLAR = { liveV: 50, minW: 500, spreadPct: 40, weakShare: 0.6 } as const;

const solarStrings: Check = ({ read, copy, whole }) => {
  const strings = [1, 2, 3, 4]
    .filter((i) => (read(`DCVoltagePV${i}`) ?? 0) > SOLAR.liveV)
    .map((i) => ({ name: `PV${i}`, watts: read(`DCPowerPV${i}`) ?? 0 }));
  const watts = strings.map((s) => s.watts),
    spread = spreadPct(watts);
  if (strings.length < 2 || sum(watts) <= SOLAR.minW || spread < SOLAR.spreadPct) return null;
  const weak = strings.filter((s) => s.watts < Math.max(...watts) * SOLAR.weakShare).map((s) => s.name);
  return {
    tone: "info",
    title: copy.unevenSolar(Math.round(spread)),
    detail: about(
      strings.map((s) => `${s.name} ${whole(s.watts)} W`).join(" · ") + copy.weakStrings(weak.join(", ")),
      copy.weakStringsDetail,
    ),
  };
};

const CHECKS: Check[] = [
  phaseLoad,
  idleChannels,
  inverterLoad,
  gridVoltage,
  voltageSpread,
  gridFrequency,
  inverterTemperature,
  batteryTemperature,
  solarStrings,
];

export function diagnose(
  {
    dataList,
    gridNominal = {},
    battChannelsActive = [],
  }: Pick<DeviceSnapshot, "dataList" | "gridNominal" | "battChannelsActive">,
  locale: AppLocale = APP_LOCALE,
): Insight[] {
  const format = (digits: number) => {
    const f = new Intl.NumberFormat(localeSettings[locale].intl, {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    });
    return (n: number) => f.format(n);
  };
  const inspection: Inspection = {
    read: readMeasures(dataList),
    nominal: gridNominal,
    channels: battChannelsActive,
    copy: localized(diagnosticsCatalog, locale),
    whole: format(0),
    tenths: format(1),
  };
  return CHECKS.flatMap((check) => check(inspection) ?? []);
}
