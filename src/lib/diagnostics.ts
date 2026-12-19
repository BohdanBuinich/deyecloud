import { APP_LOCALE, localeSettings, localized, type AppLocale } from "../locales/config";
import { diagnosticsCatalog } from "../locales/diagnostics";
import type { DeviceData } from "./api";
import type { Insight } from "./analysis";
import { batteryChannels } from "./device";

//


// Grid nominals are a property of the SITE (230 V/50 Hz here, 120 V/60 Hz in North
// America), so they are NOT hardcoded — they come in from config via `GridNominal`.
//
// They are also deliberately NOT inferred from the live readings. Snapping the
// measured voltage to the nearest standard sounds adaptive but is self-defeating:
// on a 230 V site where every phase has sagged to 200 V, the "inferred nominal"
// becomes 200 and the brownout is declared healthy — the inference hides exactly
// the common-mode fault the check exists to catch. A measurement cannot be both
// the baseline and the anomaly.
//
// So: absolute V/Hz alarms run only when a nominal is supplied independently.
// Without one they are skipped, and only the RELATIVE checks (phase-to-phase
// spread) run — those compare phases against each other and stay valid with no
// baseline at all.
export interface GridNominal { v?: number; hz?: number; }
const TOLERANCE_V = 0.1; // ±10% — the band virtually every grid code uses
const TOLERANCE_HZ = 0.01; // ±1% → ±0.5 Hz on a 50 Hz grid, ±0.6 Hz on 60 Hz
const PHASE_V_SPREAD_PCT = 6; // healthy 3-phase supplies sit well inside this

function reader(list: DeviceData[]) {
  const map = new Map<string, number>();
  for (const d of list || []) {
    const v = Number(d.value);
    if (!Number.isNaN(v)) map.set(d.key, v);
  }
  return (k: string) => map.get(k);
}

function spread(vals: number[]): { max: number; min: number; sum: number; pct: number } {
  const max = Math.max(...vals), min = Math.min(...vals);
  const sum = vals.reduce((a, x) => a + x, 0);
  return { max, min, sum, pct: max > 0 ? ((max - min) / max) * 100 : 0 };
}

// Site knowledge learned from history (worker: device_samples). Like GridNominal it
// is supplied, never inferred from the snapshot being judged:
//   activeBatteryChannels — DC channels that have EVER carried real current (known
//   topology is permanent per inverter SN; a deliberate rewiring needs an explicit
//   reset of meta batt_chan_seen_<sn>, never an age-out). A `BatteryCurrentN` key
//   that has never shown current is a placeholder of the inverter model (parallel
//   packs report through one BMS master), not a tripped pack. undefined = no
//   history yet → the channel check stays silent.
export interface DeviceContext { activeBatteryChannels?: number[]; }
const PHASE_LOAD_INFO = 0.5;  // heavy phase ≥50 % of its rated share → worth a note
const PHASE_LOAD_WARN = 0.8;  // ≥80 % → real thermal/breaker stress → warn

export function analyzeDevice(dataList: DeviceData[], nominal: GridNominal = {}, ctx: DeviceContext = {}, locale: AppLocale = APP_LOCALE): Insight[] {
  const copy = localized(diagnosticsCatalog, locale);
  const numberLocale = localeSettings[locale].intl;
  const w = (n: number) => Math.round(n).toLocaleString(numberLocale);
  const f1 = (n: number) => n.toLocaleString(numberLocale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const out: Insight[] = [];
  if (!dataList || !dataList.length) return out;
  const n = reader(dataList);
  const phases = ["A", "B", "C"] as const;

  const load = phases.map((p) => n(`LoadPhasePower${p}`)).filter((x): x is number => x != null);
  // Imbalance only matters relative to what a phase can carry: the baseline is the
  // inverter's rated power ÷ 3 (a supplied nameplate, not inferred). One 1.5 kW
  // air-con on a 4 kW/phase inverter is 37 % of the phase — normal life, silent.
  // No RatedPower → no baseline → silent (config-or-silent, as with grid nominals).
  const rated = n("RatedPower");
  const perPhase = rated && rated > 0 ? rated / 3 : null;
  if (load.length === 3 && perPhase) {
    const s = spread(load.map(Math.abs));
    const stress = s.max / perPhase;
    if (s.pct >= 40 && stress >= PHASE_LOAD_INFO) {
      const heavy = phases[load.map(Math.abs).indexOf(s.max)];
      out.push({
        tone: s.pct >= 65 && stress >= PHASE_LOAD_WARN ? "warn" : "info",
        title: copy.phaseImbalance(Math.round(s.pct)),
        detail:
          copy.highestPhase(heavy, w(s.max), Math.round((s.max / s.sum) * 100)) +
          copy.lowestPhase(w(s.min)),
        sub: [
          phases.map((p, i) => copy.phaseLoad(p, w(Math.abs(load[i])))).join(" · "),
          copy.unevenLoadDetail,
        ],
      });
    }
  }

  // Only channels KNOWN to carry current (from history) can be "idle" — see DeviceContext.
  const chans = ctx.activeBatteryChannels ? batteryChannels(dataList).filter((ch) => ctx.activeBatteryChannels!.includes(ch)) : [];
  if (chans.length >= 2) {
    const cur = chans.map((ch) => n(`BatteryCurrent${ch}`) ?? 0);
    const mag = cur.map(Math.abs);
    const s = spread(mag);
    const idle = chans.filter((_, i) => mag[i] < Math.max(0.5, s.max * 0.15));
    const detail = chans.map((ch, i) => copy.batteryChannel(ch, f1(cur[i]))).join(" · ");
    if (s.max >= 2 && idle.length) {
      out.push({
        tone: "warn",
        title: copy.idleChannels(idle.join(", ")),
        detail: copy.channelDetail(detail, f1(s.max)),
        sub: [
          copy.idleChannelCauses,
          copy.idleChannelEffects,
        ],
      });
    }
  }

  // (rated read once above, for the phase-load baseline)
  const outPow = n("TotalInverterOutputPower");
  if (rated && rated > 0 && outPow != null && outPow > 50) {
    const pct = (outPow / rated) * 100;
    if (pct >= 85) {
      out.push({
        tone: pct >= 95 ? "warn" : "info",
        title: copy.highLoad(Math.round(pct)),
        detail: copy.highLoadDetail(w(outPow), w(rated)),
      });
    }
  }

  const gv = [1, 2, 3].map((i) => ({ ph: `L${i}`, v: n(`GridVoltageL${i}`) })).filter((x) => x.v != null && x.v! > 50) as { ph: string; v: number }[];

  if (gv.length && nominal.v && nominal.v > 0) {
    const lo = nominal.v * (1 - TOLERANCE_V), hi = nominal.v * (1 + TOLERANCE_V);
    const bad = gv.filter((x) => x.v < lo || x.v > hi);
    if (bad.length) {
      out.push({
        tone: "warn",
        title: copy.gridVoltageOutOfRange,
        detail:
          bad.map((x) => `${x.ph} ${f1(x.v)} V`).join(" · ") +
          copy.gridVoltageRange(Math.round(lo), Math.round(hi), nominal.v, Math.round(TOLERANCE_V * 100)),
        sub: [copy.repeatedVoltage],
      });
    }
  }

  if (gv.length === 3) {
    const s = spread(gv.map((x) => x.v));
    if (s.pct >= PHASE_V_SPREAD_PCT) {
      out.push({
        tone: "warn",
        title: copy.voltageSpread(Math.round(s.pct)),
        detail: gv.map((x) => `${x.ph} ${f1(x.v)} V`).join(" · "),
        sub: [copy.voltageSpreadDetail],
      });
    }
  }

  const hz = n("GridFrequency") ?? n("ACOutputFrequencyR");
  if (hz != null && hz > 0 && nominal.hz && nominal.hz > 0) {
    const tol = nominal.hz * TOLERANCE_HZ;
    if (Math.abs(hz - nominal.hz) > tol) {
      out.push({
        tone: "warn",
        title: copy.gridFrequency(hz.toFixed(2)),
        detail: copy.frequencyRange(nominal.hz.toFixed(2), tol.toFixed(2)),
      });
    }
  }

  const tInv = n("AC Temperature");
  if (tInv != null && tInv >= 60) {
    out.push({
      tone: tInv >= 75 ? "warn" : "info",
      title: copy.hotInverter(f1(tInv)),
      detail: tInv >= 75 ? copy.criticalInverter : copy.warmInverter,
    });
  }
  const tBat = n("Temperature- Battery");
  if (tBat != null && (tBat >= 45 || tBat <= 5)) {
    out.push({
      tone: "warn",
      title: copy.batteryTemperature(f1(tBat)),
      detail: tBat >= 45 ? copy.hotBattery : copy.coldBattery,
    });
  }

  const chg = n("TotalChargeEnergy"), dis = n("TotalDischargeEnergy");
  if (chg && dis && chg > 50) {
    const ratio = (dis / chg) * 100;
    if (ratio < 85) {
      out.push({
        tone: "info",
        title: copy.batteryEnergyRatio(Math.round(ratio)),
        detail: copy.lifetimeBatteryEnergy(w(chg), w(dis)),
        sub: [copy.energyRatioDetail],
      });
    }
  }

  const strings = [1, 2, 3, 4]
    .map((i) => ({ i, v: n(`DCVoltagePV${i}`) ?? 0, p: n(`DCPowerPV${i}`) ?? 0 }))
    .filter((x) => x.v > 50);
  if (strings.length >= 2) {
    const s = spread(strings.map((x) => x.p));
    if (s.sum > 500 && s.pct >= 40) {
      const weak = strings.filter((x) => x.p < s.max * 0.6).map((x) => `PV${x.i}`);
      out.push({
        tone: "info",
        title: copy.unevenSolar(Math.round(s.pct)),
        detail: strings.map((x) => `PV${x.i} ${w(x.p)} W`).join(" · ") + copy.weakStrings(weak.join(", ")),
        sub: [copy.weakStringsDetail],
      });
    }
  }

  return out;
}
