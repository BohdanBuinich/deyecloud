import { formatNumber } from "./locale";
import { localized } from "../locales/config";
import { analysisCatalog } from "../locales/analysis";
import type { Latest } from "./api";
import { DEFAULT_SETTINGS, hasTariff, type Settings } from "./settings";
import { savingsOf } from "./economics";
import { siteHour, siteClock, siteToday } from "./format";

const copy = localized(analysisCatalog);

export interface Insight { tone: "ok" | "info" | "warn" | "tip"; title: string; detail: string; sub?: string[]; }

// The tariff is the USER's, not a constant. The money cards (Home/History/Lifetime)
// already run through economics.savingsOf with the saved settings, so the insight
// text has to use the same numbers or the same screen shows two different figures.
// Settings are optional so callers that genuinely have none still work — they fall
// back to the same defaults the settings hook starts from.
const rateOf = (s?: Settings) => (s || DEFAULT_SETTINGS);
const rateNote = (s: Settings) =>
  copy.rateNote(s.rate, s.sellRate > 0 ? copy.exportNote(s.sellRate) : "");

const b = (n: number) => formatNumber(Math.round(n));
const u = (n: number) => formatNumber(Number(n) || 0, 1);

export function analyze(l: Latest, capacityKw?: number, settings?: Settings): Insight[] {
  const out: Insight[] = [];
  const st = rateOf(settings);
  const bs = (l.battStatus || "").toUpperCase();
  const hour = siteHour(l.updatedAt || Date.now() / 1000);
  const daytime = hour >= 6 && hour < 18;
  const kw = (w: number) => formatNumber(Math.abs(w) / 1000, 2);
  const hasBatt = (l.soc || 0) > 0.5 || l.chargeToday > 0.05 || l.dischargeToday > 0.05 || Math.abs(l.battPower) > 15 || /CHARGE|DIS/.test(bs);

  const producing = l.genPower > 100;
  const buying = l.gridPower > 20;
  const surplus = l.genPower - l.usePower;
  const discharging = bs.includes("DIS");
  const socR = Math.round(l.soc);
  let rec: string;
  if (producing && surplus > 200) {
    rec = copy.sunnySurplus(kw(surplus));
  } else if (producing && buying) {
    rec = copy.solarAndGrid(kw(l.gridPower));
  } else if (producing) {
    rec = copy.balanced;
  } else if (discharging) {
    rec = copy.batteryOnly(socR, l.soc <= 25 ? copy.batteryLowNote : copy.batteryNormalNote);
  } else if (buying) {
    rec = copy.gridOnly(daytime ? copy.lackOfSun : copy.atNight, kw(l.gridPower));
  } else {
    rec = copy.lightLoad;
  }
  out.push({ tone: "tip", title: copy.advice, detail: rec });

  const now: string[] = [];
  if (l.genPower > 5) now.push(copy.solarPower(kw(l.genPower)));
  else now.push(daytime ? copy.noSolar : copy.noSolarAtNight);
  if (l.gridPower > 5) now.push(copy.gridImport(kw(l.gridPower)));
  else if (l.gridPower < -5) now.push(copy.gridExport(kw(l.gridPower)));
  if (bs.includes("CHARGE")) now.push(copy.batteryIn(kw(l.battPower)));
  else if (bs.includes("DIS")) now.push(copy.batteryOut(kw(l.battPower)));
  out.push({
    tone: "info",
    title: copy.now(siteClock(l.updatedAt || Date.now() / 1000), kw(l.usePower)),
    detail: now.join(" · "),
  });

  const pvDirect = Math.max(0, l.genToday - l.chargeToday - l.sellToday);
  const selfCons = l.genToday > 0.1 ? ((l.genToday - l.sellToday) / l.genToday) * 100 : 0;
  if (l.genToday > 0.1) {
    const sub = [copy.directSolar(u(pvDirect))];
    if (hasBatt) sub.push(copy.batteryInEnergy(u(l.chargeToday)));
    if (l.sellToday > 0.05) sub.push(copy.gridExportEnergy(u(l.sellToday)));
    const psh = capacityKw && capacityKw > 0 ? copy.equivalentSun((l.genToday / capacityKw).toFixed(1)) : "";
    out.push({
      tone: "ok",
      title: copy.producedToday(u(l.genToday)),
      detail: copy.selfConsumed(Math.round(selfCons), psh),
      sub,
    });
  }

  if (l.useToday > 0.1) {
    const selfSuff = Math.max(0, Math.min(100, ((l.useToday - l.buyToday) / l.useToday) * 100));
    out.push({
      tone: selfSuff >= 60 ? "ok" : "info",
      title: copy.consumedToday(u(l.useToday)),
      detail: copy.selfSufficiency(Math.round(selfSuff)),
      sub: [
        copy.solarDirectEnergy(u(pvDirect)),
        ...(hasBatt ? [copy.batteryOutEnergy(u(l.dischargeToday))] : []),
        copy.gridImportEnergy(u(l.buyToday)),
      ],
    });
  }

  if (l.useToday > 0.1 && hasTariff(st)) {
    const woSolar = l.useToday * st.rate;
    const cost = l.buyToday * st.rate;
    const saved = savingsOf({ use: l.useToday, buy: l.buyToday, sell: l.sellToday }, st);
    out.push({
      tone: saved < 0 ? "info" : "ok",
      title: saved < 0 ? copy.extraCostToday(b(-saved)) : copy.savedToday(b(saved)),
      detail: copy.comparedCosts(b(woSolar), b(cost)),
      sub: [rateNote(st)],
    });
  }

  if (hasBatt) {
    const battNet = l.chargeToday - l.dischargeToday;
    if (l.soc <= 20) {
      out.push({
        tone: "warn",
        title: copy.lowBattery(Math.round(l.soc)),
        detail: bs.includes("CHARGE") ? copy.charging : copy.lowBatteryNoCharge,
      });
    } else {
      out.push({
        tone: "ok",
        title: copy.battery(Math.round(l.soc)),
        detail: copy.batterySummary(u(l.chargeToday), u(l.dischargeToday), battNet >= 0 ? "+" : "", u(battNet)),
      });
    }
  }

  return out;
}

const TH_MONTH = [copy.january, copy.february, copy.march, copy.april, copy.may, copy.june, copy.july, copy.august, copy.september, copy.october, copy.november, copy.december];
const monthTh = (ym: string) => { const m = Number(String(ym).slice(5, 7)); return TH_MONTH[m - 1] || ym; };

const clockOf = (ts: number) => siteClock(ts); // site clock — see format.ts
const clamp100 = (x: number) => Math.round(Math.max(0, Math.min(100, x)));

export interface DayTotals { gen: number; use: number; buy: number; sell: number; charge: number; discharge: number; }
export function analyzeHistory(range: "day" | "month" | "year", points: any[], capacityKw?: number, totals?: DayTotals | null, settings?: Settings): Insight[] {
  if (!points || !points.length) return [];
  const cap = capacityKw && capacityKw > 0 ? capacityKw : 0;
  const st = rateOf(settings);
  return range === "day" ? analyzeDay(points, cap, st, totals) : analyzeSpan(range, points, cap, st);
}

function analyzeDay(points: any[], cap: number, st: Settings, totals?: DayTotals | null): Insight[] {
  const out: Insight[] = [];
  const kw = (w: number) => (w / 1000).toFixed(2);
  const fr = points.filter((p) => p.ts != null).sort((a, b) => a.ts - b.ts);

  let pkGen = 0, pkGenTs = 0, pkUse = 0, pkUseTs = 0;
  for (const p of fr) {
    const g = p.gen_power || 0, us = p.use_power || 0;
    if (g > pkGen) { pkGen = g; pkGenTs = p.ts; }
    if (us > pkUse) { pkUse = us; pkUseTs = p.ts; }
  }

  const integ = (val: (p: any) => number) => {
    let wh = 0;
    for (let i = 1; i < fr.length; i++) {
      const dt = Math.min(fr[i].ts - fr[i - 1].ts, 1800);
      if (dt <= 0) continue;
      wh += ((val(fr[i - 1]) + val(fr[i])) / 2) * (dt / 3600);
    }
    return wh / 1000;
  };
  const exact = !!(totals && ((totals.gen || 0) > 0 || (totals.use || 0) > 0));
  const genKwh = exact ? totals!.gen : integ((p) => Math.max(0, p.gen_power || 0));
  const useKwh = exact ? totals!.use : integ((p) => Math.max(0, p.use_power || 0));
  const expKwh = exact ? totals!.sell : integ((p) => Math.max(0, -(p.grid_power || 0)));
  const impKwh = exact ? totals!.buy : integ((p) => Math.max(0, p.grid_power || 0));
  const chgKwh = exact ? totals!.charge : integ((p) => Math.max(0, -(p.batt_power || 0)));
  const disKwh = exact ? totals!.discharge : integ((p) => Math.max(0, p.batt_power || 0));
  const toLoad = Math.max(0, genKwh - chgKwh - expKwh);

  let socMin: number | null = null, socMinTs = 0, socMax: number | null = null;
  for (const p of fr) {
    if (p.soc == null) continue;
    if (socMin == null || p.soc < socMin) { socMin = p.soc; socMinTs = p.ts; }
    if (socMax == null || p.soc > socMax) socMax = p.soc;
  }

  const hasBatt = socMax != null || chgKwh > 0.05 || disKwh > 0.05 || fr.some((p) => Math.abs(p.batt_power || 0) > 15);
  const usedGrid = impKwh > 0.05 || expKwh > 0.05 || fr.some((p) => Math.abs(p.grid_power || 0) > 8);

  if (!exact && fr.length < 3) {
    out.push({
      tone: "tip", title: copy.daySummary,
      detail: pkGen > 50 ? copy.peakSolar(kw(pkGen), clockOf(pkGenTs)) : copy.noSignificantSolar,
    });
    if (pkUse > 50) out.push({ tone: "info", title: copy.peakLoad(kw(pkUse)), detail: copy.at(clockOf(pkUseTs)) });
    return out;
  }

  const prod = fr.filter((p) => (p.gen_power || 0) > 100);
  const sunStart = prod.length ? prod[0].ts : 0;
  const sunEnd = prod.length ? prod[prod.length - 1].ts : 0;
  const sunHrs = sunStart && sunEnd ? (sunEnd - sunStart) / 3600 : 0;
  const psh = cap ? genKwh / cap : 0;
  const clouds = middayClouds(fr);
  let baseLoad = Infinity;
  for (const p of fr) if ((p.gen_power || 0) < 50 && (p.use_power || 0) > 0) baseLoad = Math.min(baseLoad, p.use_power);
  if (!Number.isFinite(baseLoad)) baseLoad = 0;

  const selfCons = genKwh > 0.05 ? clamp100(((genKwh - expKwh) / genKwh) * 100) : 0;
  const selfSuff = useKwh > 0.05 ? clamp100(((useKwh - impKwh) / useKwh) * 100) : 0;

  if (genKwh > 0.05) {
    const capPct = cap ? copy.percentCapacity(Math.round((pkGen / 1000 / cap) * 100), cap) : "";
    out.push({
      tone: "tip", title: copy.dailySolar(u(genKwh)),
      detail: copy.peakGeneration(kw(pkGen), clockOf(pkGenTs), capPct),
      sub: [
        sunHrs > 0 ? copy.solarHours(clockOf(sunStart), clockOf(sunEnd), sunHrs.toFixed(1)) : "",
        cap ? copy.dailySun(psh.toFixed(1)) : "",
      ].filter(Boolean),
    });
  } else {
    out.push({ tone: "info", title: copy.lowProduction, detail: copy.lowProductionDetail });
  }

  if (useKwh > 0.05) {
    out.push({
      tone: "info", title: copy.dailyUse(u(useKwh)),
      detail: copy.peakUsage(kw(pkUse), clockOf(pkUseTs)),
      sub: baseLoad > 60 ? [copy.baseLoad(kw(baseLoad))] : undefined,
    });
  }

  if (genKwh > 0.1) {
    const sub = [copy.localUse(u(toLoad))];
    if (hasBatt) sub.push(copy.approxBatteryIn(u(chgKwh)));
    if (expKwh > 0.05) sub.push(copy.approxGridExport(u(expKwh)));
    out.push({
      tone: "ok", title: copy.solarUse(selfCons),
      detail: expKwh > genKwh * 0.15 ? copy.hadExport : copy.littleExport,
      sub,
    });
  }

  if (chgKwh > 0.05 || disKwh > 0.05 || socMin != null) {
    const low = socMin != null && socMin <= 15;
    out.push({
      tone: low ? "warn" : "ok",
      title: copy.batteryEnergy(u(chgKwh), u(disKwh)),
      detail: low ? copy.lowestBattery(Math.round(socMin!), clockOf(socMinTs)) : copy.batteryFlow,
      sub: socMin != null ? [copy.minCharge(Math.round(socMin), socMax != null ? copy.maxCharge(Math.round(socMax)) : "")] : undefined,
    });
  }

  if (impKwh > 0.05) {
    out.push({
      tone: selfSuff >= 70 ? "ok" : "info",
      title: copy.coveredConsumption(selfSuff),
      detail: copy.imported(u(impKwh), expKwh > 0.05 ? copy.exported(u(expKwh)) : ""),
    });
  } else if (useKwh > 0.1) {
    const offGrid = hasBatt && !usedGrid;
    out.push({
      tone: "ok",
      title: offGrid ? copy.noImport : copy.almostSelfSufficient,
      detail: offGrid ? copy.coveredBySolarAndBattery : copy.littleImport,
    });
  }

  if (useKwh > 0.1 && hasTariff(st)) {
    const woSolar = useKwh * st.rate, cost = impKwh * st.rate;
    const sv = savingsOf({ use: useKwh, buy: impKwh, sell: expKwh }, st);
    out.push({
      tone: sv < 0 ? "info" : "ok", title: sv < 0 ? copy.extraCostDay(b(-sv)) : copy.savedDay(b(sv)),
      detail: copy.dailyCosts(b(woSolar), b(cost)),
      sub: [rateNote(st)],
    });
  }

  out.push({ tone: "tip", title: copy.summary, detail: dayVerdict({ genKwh, useKwh, selfSuff, impKwh, expKwh, cap, psh, socMin, socMinTs, baseLoad, hasBatt, usedGrid, clouds }) });
  return out;
}

function middayClouds(fr: any[]): "clear" | "intermittent" | "overcast" | null {
  const core = fr.filter((p) => { const h = siteHour(p.ts); return h >= 10 && h < 14; });
  if (core.length < 4) return null;
  let peak = 0;
  for (const p of core) peak = Math.max(peak, p.gen_power || 0);
  if (peak < 500) return "overcast";
  let below = 0;
  for (const p of core) if ((p.gen_power || 0) < peak * 0.5) below++;
  const ratio = below / core.length;
  return ratio > 0.3 ? "intermittent" : ratio < 0.1 ? "clear" : null;
}

function dayVerdict(m: {
  genKwh: number; useKwh: number; selfSuff: number; impKwh: number; expKwh: number; cap: number; psh: number;
  socMin: number | null; socMinTs: number; baseLoad: number; hasBatt: boolean; usedGrid: boolean;
  clouds: "clear" | "intermittent" | "overcast" | null;
}): string {
  const parts: string[] = [];
  if (m.cap && m.genKwh > 0.1) {
    if (m.psh >= 4.5) parts.push(copy.sunny);
    else if (m.psh >= 3) parts.push(copy.goodSun);
    else if (m.psh >= 1.2) parts.push(copy.lessSun);
    else parts.push(copy.littleSun);
  } else if (m.genKwh <= 0.1) {
    parts.push(m.hasBatt ? copy.scarceSolarWithBatt : copy.scarceSolarWithoutBatt);
  }
  if (m.clouds === "intermittent") parts.push(copy.productionDips);
  else if (m.clouds === "clear" && m.cap && m.genKwh > m.cap) parts.push(copy.steadySolar);

  if (m.genKwh > m.useKwh * 1.05) parts.push(copy.surplus(u(m.genKwh - m.useKwh), m.hasBatt ? copy.storedOrExported : copy.soldToGrid));
  else if (m.genKwh > 0.1) parts.push(copy.deficit(m.hasBatt ? copy.withBattery : ""));

  if (m.hasBatt && !m.usedGrid && m.useKwh > 0.1) parts.push(copy.fullSelfSupply);
  else if (m.selfSuff >= 80) parts.push(copy.highSelfSupply(m.selfSuff));
  else if (m.selfSuff >= 50) parts.push(copy.moderateSelfSupply(m.selfSuff));
  else if (m.impKwh > 0.1) parts.push(copy.lowSelfSupply(m.selfSuff));

  const lowSoc = m.socMin != null && m.socMin <= 15;
  const lowAtNight = lowSoc && (() => { const h = siteHour(m.socMinTs); return h < 6 || h >= 18; })();
  if (m.hasBatt && !m.usedGrid && m.socMin != null && m.socMin <= 12) parts.push(copy.lowNoGrid);
  else if (!m.hasBatt && m.genKwh > 0.1 && m.expKwh > m.genKwh * 0.2) parts.push(copy.surplusWithoutBattery);
  else if (m.genKwh > 0.1 && m.expKwh > m.genKwh * 0.2) parts.push(copy.largeExport);
  else if (lowAtNight) parts.push(copy.lowAtNight);
  else if (lowSoc) parts.push(copy.lowInDay);
  else if (m.baseLoad > 300) parts.push(copy.highBaseLoad((m.baseLoad / 1000).toFixed(2)));

  return parts.join(" · ") || copy.insufficientData;
}

function analyzeSpan(range: "month" | "year", points: any[], cap: number, st: Settings): Insight[] {
  const out: Insight[] = [];
  const s = points.reduce(
    (a, p) => ({ gen: a.gen + (p.gen || 0), use: a.use + (p.use || 0), buy: a.buy + (p.buy || 0), sell: a.sell + (p.sell || 0) }),
    { gen: 0, use: 0, buy: 0, sell: 0 }
  );
  const unit = range === "month" ? copy.day : copy.month;
  const n = points.length || 1;
  const selfSuff = s.use > 0 ? clamp100(((s.use - s.buy) / s.use) * 100) : 0;
  const selfCons = s.gen > 0 ? clamp100(((s.gen - s.sell) / s.gen) * 100) : 0;
  const saved = savingsOf(s, st);
  const co2 = Math.max(0, (s.use - s.buy)) * st.co2Factor;

  let best = points[0], worst = points.find((p) => (p.gen || 0) > 0) || points[0];
  for (const p of points) {
    if ((p.gen || 0) > (best.gen || 0)) best = p;
    if ((p.gen || 0) > 0 && (p.gen || 0) < (worst.gen || 0)) worst = p;
  }
  const lbl = (p: any) => range === "month" ? copy.dayNumber(Number(String(p.day || "").slice(8)) || "-") : monthTh(p.month || "");
  const posDays = points.filter((p) => (p.gen || 0) >= (p.use || 0)).length;
  const noBuyDays = points.filter((p) => (p.buy || 0) < 0.5).length;

  const today = siteToday();
  const last = points[points.length - 1] || {};
  const isCurrent = range === "month"
    ? String(last.day || "").slice(0, 7) === today.slice(0, 7)
    : String(last.month || "").slice(0, 4) === today.slice(0, 4);
  const span = range === "month" ? (isCurrent ? copy.thisMonth : copy.fullMonth) : (isCurrent ? copy.thisYear : copy.fullYear);
  const whole = range === "month" ? copy.estimatedMonth : copy.estimatedYear;
  // big kWh sums read better without a decimal (1,077 not 1076.6)
  const kwh = (n: number) => (n >= 100 ? b(n) : u(n));

  out.push({
    tone: "tip", title: copy.rollup,
    detail: copy.rollupTotals(span, kwh(s.gen), kwh(s.use), selfSuff),
  });

  // the savings card above, so this one is about energy only.
  if (isCurrent && n >= 2) {
    const total = range === "month" ? new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)), 0)).getUTCDate() : 12;
    if (n < total) {
      out.push({
        tone: "info", title: copy.rollupForecast(whole, kwh((s.gen / n) * total)),
        detail: copy.elapsed(n, total, unit),
      });
    }
  }

  if (hasTariff(st)) out.push({
    tone: saved < 0 ? "info" : "ok",
    title: copy.noSolarCost(b(s.use * st.rate)),
    detail: copy.rollupCost(b(s.buy * st.rate), saved < 0 ? copy.extraCost(b(-saved)) : copy.saved(b(saved))),
    sub: [copy.ratesAndCarbon(rateNote(st), b(co2))],
  });
  out.push({
    tone: "info", title: copy.average(unit, u(s.gen / n), u(s.use / n)),
    detail: copy.coverage(n, unit),
    sub: cap ? [copy.relativeProduction((s.gen / n / cap).toFixed(2), unit)] : undefined,
  });
  out.push({
    tone: "ok", title: range === "month" ? copy.bestDay(lbl(best)) : copy.bestMonth(lbl(best)),
    detail: copy.production(u(best.gen || 0)),
    sub: [copy.lowest(range === "month" ? copy.lowestDay : copy.lowestMonth, lbl(worst), u(worst.gen || 0)), copy.daysWithSurplus(posDays, n, unit)],
  });
  if (s.sell > 0.5) {
    out.push({ tone: "info", title: copy.totalExport(u(s.sell)), detail: copy.selfConsumedWithExport(selfCons) });
  } else {
    out.push({ tone: "ok", title: copy.selfConsumedSolar(selfCons), detail: copy.littleExportSolar });
  }
  if (noBuyDays > 0) out.push({ tone: "ok", title: copy.littleImportPeriods(noBuyDays, unit), detail: copy.littleImportNote(unit) });
  return out;
}
