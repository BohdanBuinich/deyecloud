import { historyViewCopy } from "../locales/historyView";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getHistory, type HistTotals } from "../lib/api";
import { useSmartPoll } from "../lib/usePoll";
import { hasTariff, useSettings } from "../lib/settings";
import { savingsOf, savingsLabel, co2Of, formatMoney } from "../lib/economics";
import { cardP, plate, h2Mid } from "../lib/ui";
import { IconChevron, IconSun, IconHouse, IconBattery, IconGrid } from "../lib/icons";
import { BarChart, LineMini, Legend } from "./Chart";
import { MetricSection } from "./MetricSection";
import { Collapsible } from "./Collapsible";
import { InfoTip } from "./InfoTip";
import { PowerProfile } from "./PowerProfile";
import { LifetimeView } from "./LifetimeView";
import { InsightList } from "./InsightList";
import { analyzeHistory } from "../lib/analysis";
import { powerUnits, SITE_TIME_ZONE, siteClock, siteDateTime, siteDayBounds, siteHour, siteToday } from "../lib/format";
import { addDays, siteHourStart } from "../lib/siteTime";
import { formatCalendarDate, formatNumber } from "../lib/locale";
import { YearInsights } from "./YearInsights";

type Range = "day" | "month" | "year" | "lifetime";
const TABS: { k: Range; label: string }[] = [
  { k: "day", label: historyViewCopy.day },
  { k: "month", label: historyViewCopy.month },
  { k: "year", label: historyViewCopy.year },
  { k: "lifetime", label: historyViewCopy.all },
];
const dateKey = (day: Date) => day.toISOString().slice(0, 10);
const calendarDate = (day: string) => new Date(day + "T00:00:00Z");
const siteCalendarDate = () => calendarDate(siteToday());
const noonStart = (day: Date) => siteHourStart(dateKey(day), 12, SITE_TIME_ZONE);
const noonEnd = (day: Date) => siteHourStart(addDays(dateKey(day), 1), 12, SITE_TIME_ZONE);
const noonIsCurrent = (day: Date) => {
  const now = Date.now() / 1000;
  return now >= noonStart(day) && now < noonEnd(day);
};

export function HistoryView({ active, stationId, isPrimary = true, capacity, resident = false }: { resident?: boolean; active: boolean; stationId?: number | null; isPrimary?: boolean; capacity?: number }) {
  const [range, setRange] = useState<Range>("day");
  const [ref, setRef] = useState(siteCalendarDate);
  const [points, setPoints] = useState<any[] | null>(null);
  const [totals, setTotals] = useState<HistTotals | null>(null);
  const [todayGen, setTodayGen] = useState<number | null>(null); // year view: today's partial production (from the year payload)
  const [prev, setPrev] = useState<{ points: any[]; totals: HistTotals | null } | null>(null); // previous period, for the compare row
  // Day-view window: "mid" = calendar day 00:00→24:00 (certified totals, compare,
  // middle, which is what a solar+battery day actually looks like. Noon mode is
  // stitched from two calendar days' samples, so certified day totals don't apply
  // (the summary there is integrated from the 5-min power curve instead).
  const [dayWin, setDayWin] = useState<"mid" | "noon">("mid");
  const noon = range === "day" && dayWin === "noon";
  const { settings } = useSettings(!resident);

  // Monotonic request id — a slow older fetch (after a fast range/station switch or
  // a tab wake) is ignored so it can't overwrite the current period's state.
  const reqRef = useRef(0);
  const load = useCallback((clearOnError: boolean) => {
    if (range === "lifetime") return; // lifetime has its own loader
    const id = ++reqRef.current;
    if (range === "day" && dayWin === "noon") {
      const secondDay = addDays(dateKey(ref), 1);
      const start = noonStart(ref), end = noonEnd(ref);
      const bExists = Date.now() / 1000 >= siteDayBounds(secondDay)[0];
      Promise.all([
        getHistory("day", dateKey(ref), stationId),
        bExists ? getHistory("day", secondDay, stationId) : Promise.resolve({ points: [] } as any),
      ]).then(([a, b]) => {
        if (id !== reqRef.current) return;
        setPoints([...(a.points || []), ...(b.points || [])].filter((p: any) => p.ts >= start && p.ts < end));
        setTotals(null); // calendar-day totals don't describe this window
      }).catch(() => { if (id === reqRef.current && clearOnError) setPoints([]); });
      return;
    }
    getHistory(range, dateKey(ref), stationId)
      .then((r) => { if (id === reqRef.current) { setPoints(r.points || []); setTotals(r.totals ?? null); setTodayGen((r as any).todayGen ?? null); } })
      .catch(() => { if (id === reqRef.current && clearOnError) setPoints([]); });
  }, [range, ref, stationId, dayWin]);

  useEffect(() => {
    if (!active || range === "lifetime") return;
    setPoints(null); setTotals(null); setPrev(null);
    load(true);
    if (range === "day" && dayWin === "noon") return; // no compare row in the noon window
    // Previous period (yesterday / last month / last year) — cached server-side,
    // immutable, one extra request. Failure just hides the compare row.
    const p = new Date(ref);
    if (range === "day") p.setUTCDate(p.getUTCDate() - 1);
    else if (range === "month") { p.setUTCDate(1); p.setUTCMonth(p.getUTCMonth() - 1); }
    else { p.setUTCDate(1); p.setUTCFullYear(p.getUTCFullYear() - 1); }
    const id = reqRef.current;
    getHistory(range, dateKey(p), stationId)
      .then((r) => { if (id === reqRef.current) setPrev({ points: r.points || [], totals: r.totals ?? null }); })
      .catch(() => {});
  }, [active, load, range]);

  // immutable so we skip them; the poll also pauses while the tab is hidden.
  const nowD = siteCalendarDate();
  const isCurrent = range === "day" ? (dayWin === "noon" ? noonIsCurrent(ref) : dateKey(ref) === dateKey(nowD))
    : range === "month" ? (ref.getUTCFullYear() === nowD.getUTCFullYear() && ref.getUTCMonth() === nowD.getUTCMonth())
      : range === "year" ? ref.getUTCFullYear() === nowD.getUTCFullYear() : false;
  useSmartPoll(() => load(false), 60000, active && range !== "lifetime" && isCurrent);

  // Clear points on tab change so we never render the previous range's data
  // shape against the new range (e.g. day frames have no .day/.month → crash).
  // Before noon, the active noon-to-noon window started yesterday.
  const currentAnchor = (w: "mid" | "noon") => {
    const today = siteCalendarDate();
    if (w === "noon" && Date.now() / 1000 < noonStart(today)) today.setUTCDate(today.getUTCDate() - 1);
    return today;
  };
  const changeRange = (r: Range) => { reqRef.current++; setRange(r); setRef(r === "day" ? currentAnchor(dayWin) : siteCalendarDate()); setPoints(null); setTotals(null); setPrev(null); };
  const changeDayWin = (w: "mid" | "noon") => {
    reqRef.current++; // kill any in-flight fetch of the old window immediately
    setDayWin(w); setPoints(null); setTotals(null); setPrev(null);
    // Re-anchor ONLY when leaving the cycle that contains now — a historical date
    // the user navigated to stays put in both directions.
    const leavingCurrent = dateKey(ref) === dateKey(currentAnchor(dayWin));
    if (leavingCurrent) setRef(currentAnchor(w));
  };
  // Anchor to day 1 before month/year math so the 31st never skips a short month.
  const shift = (dir: number) => setRef((d) => {
    const n = new Date(d);
    if (range === "day") n.setUTCDate(n.getUTCDate() + dir);
    else if (range === "month") { n.setUTCDate(1); n.setUTCMonth(n.getUTCMonth() + dir); }
    else { n.setUTCDate(1); n.setUTCFullYear(n.getUTCFullYear() + dir); }
    return n;
  });

  const now = siteCalendarDate();
  const atNow = range === "day" ? (noon ? noonIsCurrent(ref) : dateKey(ref) === dateKey(now))
    : range === "month" ? ref.getUTCFullYear() === now.getUTCFullYear() && ref.getUTCMonth() === now.getUTCMonth()
      : ref.getUTCFullYear() === now.getUTCFullYear();
  const dShort = (d: Date) => formatCalendarDate(dateKey(d), { day: "numeric", month: "short" });
  const refNext = new Date(ref); refNext.setUTCDate(refNext.getUTCDate() + 1);
  const label = range === "day"
    ? noon ? historyViewCopy.noonDates(dShort(ref), dShort(refNext))
      : (dateKey(ref) === dateKey(now) ? historyViewCopy.today : formatCalendarDate(dateKey(ref), { day: "numeric", month: "short", year: "numeric" }))
    : range === "month" ? formatCalendarDate(dateKey(ref), { month: "long", year: "numeric" })
      : historyViewCopy.yearLabel(ref.getUTCFullYear());

  const sum = (k: string) => (points || []).reduce((a, p) => a + (Number(p[k]) || 0), 0);
  const lastSoc = points && points.length ? Math.round(Number(points[points.length - 1].soc) || 0) : 0;
  const insights = useMemo(
    () => (points && points.length && range !== "lifetime" && !noon ? analyzeHistory(range, points, capacity, totals, settings) : []),
    [range, points, capacity, totals, settings, noon],
  );

  // ── period money + carbon (single shared formula via economics.savingsOf) ──
  // For the day the certified totals carry use/buy/sell; month/year sum the rows.
  const periodTotals = range === "day" ? totals
    : { gen: sum("gen"), use: sum("use"), buy: sum("buy"), sell: sum("sell"), charge: sum("charge"), discharge: sum("discharge") };
  const saved = periodTotals && hasTariff(settings) ? savingsOf(periodTotals, settings) : null;
  const co2 = periodTotals && settings.co2Factor > 0 ? co2Of(periodTotals.gen || 0, settings) : null;
  const spanWord = range === "day" ? (isCurrent ? historyViewCopy.todayLower : historyViewCopy.thatDay) : range === "month" ? (isCurrent ? historyViewCopy.thisMonth : historyViewCopy.thatMonth) : (isCurrent ? historyViewCopy.thisYear : historyViewCopy.thatYear);
  // in-progress month: the money from whole days so far, averaged and scaled to the
  // month (today is partial, so it is left out — same rule as the Home card)
  const projSaved = useMemo(() => {
    if (range !== "month" || !isCurrent || !points || !hasTariff(settings)) return null;
    const today = siteToday();
    const past = points.filter((p) => String(p.day) < today);
    const len = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)), 0)).getUTCDate();
    if (past.length < 3 || Number(today.slice(8, 10)) >= len) return null;
    const sum = (k: string) => past.reduce((a, p) => a + (Number(p[k]) || 0), 0);
    const s = savingsOf({ use: sum("use"), buy: sum("buy"), sell: sum("sell") }, settings);
    return s > 0 ? (s / past.length) * len : null;
  }, [range, isCurrent, points, settings]);

  // ── compare with the previous period, like for like ──
  // A month/year still in progress is compared with the SAME elapsed slice of the
  // previous one (day 1..today's date, month 1..this month), never with the whole
  // of it. A day is compared with the whole of yesterday (labelled so).
  const compare = useMemo(() => {
    if (!prev || !periodTotals) return null;
    let pts = prev.points;
    let curPts = points || [];
    // In-progress month/year: today / this month is incomplete, so drop that
    // boundary unit on BOTH sides — days 1..(d−1) vs the same days last month.
    let sliceN = 0;
    if (range === "month" && isCurrent) {
      // equal slice must exist in BOTH months: cap by the previous month's length (Mar 30 → 28 days vs Feb)
      const n = siteCalendarDate(); const prevLen = new Date(Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), 0)).getUTCDate();
      sliceN = Math.min(n.getUTCDate() - 1, prevLen); if (sliceN < 1) return null; pts = pts.filter((p) => Number(String(p.day).slice(8, 10)) <= sliceN); curPts = curPts.filter((p) => Number(String(p.day).slice(8, 10)) <= sliceN); }
    if (range === "year" && isCurrent) { sliceN = siteCalendarDate().getUTCMonth(); if (sliceN < 1) return null; pts = pts.filter((p) => Number(String(p.month).slice(5, 7)) <= sliceN); curPts = curPts.filter((p) => Number(String(p.month).slice(5, 7)) <= sliceN); }
    const ps = (k: string) => pts.reduce((a, p) => a + (Number(p[k]) || 0), 0);
    const cs = (k: string) => curPts.reduce((a, p) => a + (Number(p[k]) || 0), 0);
    const cur = range !== "day" && isCurrent ? { gen: cs("gen"), use: cs("use"), buy: cs("buy"), sell: cs("sell") } : periodTotals;
    let pt: { gen?: number; use?: number; buy?: number; sell?: number } | null;
    if (range === "day" && isCurrent) {
      // Yesterday up to THIS time of day, integrated from its 5-min power samples
      // (kWh = W × h / 1000) — comparing a half-day with a full day would be unfair.
      const nowTod = siteHour(Date.now() / 1000);
      const rows = pts.filter((p) => siteHour(Number(p.ts)) <= nowTod).sort((a, b) => Number(a.ts) - Number(b.ts));
      const acc = { gen: 0, use: 0, buy: 0, sell: 0 };
      for (let i = 1; i < rows.length; i++) {
        const h = Math.min(0.25, Math.max(0, (Number(rows[i].ts) - Number(rows[i - 1].ts)) / 3600)); // cap gaps at 15 min
        acc.gen += (Number(rows[i].gen_power) || 0) * h / 1000; acc.use += (Number(rows[i].use_power) || 0) * h / 1000;
        const g = Number(rows[i].grid_power) || 0; acc.buy += Math.max(0, g) * h / 1000; acc.sell += Math.max(0, -g) * h / 1000;
      }
      pt = rows.length > 1 ? acc : null;
    } else pt = range === "day" ? prev.totals : { gen: ps("gen"), use: ps("use"), buy: ps("buy"), sell: ps("sell") };
    if (!pt) return null;
    const pSaved = savingsOf(pt, settings);
    const cSaved = savingsOf(cur, settings);
    const d = (a: number, b: number) => (b > 0 ? Math.round(((a - b) / b) * 100) : null);
    return {
      label: range === "day" ? (isCurrent ? historyViewCopy.yesterdayToNow : historyViewCopy.previousDay)
        : range === "month" ? (isCurrent ? historyViewCopy.firstPreviousDays(sliceN) : historyViewCopy.previousMonth)
        : (isCurrent ? historyViewCopy.firstPreviousMonths(sliceN) : historyViewCopy.previousYear),
      gen: { now: cur.gen || 0, prev: pt.gen || 0, pct: d(cur.gen || 0, pt.gen || 0) },
      use: { now: cur.use || 0, prev: pt.use || 0, pct: d(cur.use || 0, pt.use || 0) },
      buy: { now: cur.buy || 0, prev: pt.buy || 0, pct: d(cur.buy || 0, pt.buy || 0) },
      saved: { now: cSaved, prev: pSaved },
    };
  }, [prev, points, periodTotals, range, isCurrent, settings]);
  // Noon-window summary: kWh integrated from the 5-min curve (no certified totals
  const noonSummary = useMemo(() => {
    if (!noon || !points || points.length < 2) return null;
    const rows = [...points].sort((a, b) => Number(a.ts) - Number(b.ts));
    const acc = { dayUse: 0, nightUse: 0, gen: 0, dayBuy: 0, nightBuy: 0, sell: 0, nightBatt: 0 };
    for (let i = 1; i < rows.length; i++) {
      const h = Math.min(0.25, Math.max(0, (Number(rows[i].ts) - Number(rows[i - 1].ts)) / 3600)); // cap gaps at 15 min
      const hr = siteHour(Number(rows[i].ts));
      const isDay = hr >= 6 && hr < 18;
      const use = (Number(rows[i].use_power) || 0) * h / 1000;
      const buy = Math.max(0, Number(rows[i].grid_power) || 0) * h / 1000;
      acc[isDay ? "dayUse" : "nightUse"] += use;
      acc[isDay ? "dayBuy" : "nightBuy"] += buy;
      acc.gen += (Number(rows[i].gen_power) || 0) * h / 1000;
      acc.sell += Math.max(0, -(Number(rows[i].grid_power) || 0)) * h / 1000;
      if (!isDay) acc.nightBatt += Math.max(0, Number(rows[i].batt_power) || 0) * h / 1000;
    }
    const totalUse = acc.dayUse + acc.nightUse;
    return totalUse > 0.05 ? { ...acc, totalUse, dayPct: Math.round((acc.dayUse / totalUse) * 100) } : null;
  }, [noon, points]);

  // CSV = exactly the rows on screen (works for any station, any source), built
  // client-side; the /api/export endpoint stays for scripts (default station, D1).
  const exportCsv = () => {
    if (!points || !points.length) return;
    const cell = (v: any) => { const t = v == null ? "" : String(v); return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
    let head: string[], rows: any[][];
    if (range === "day") {
      head = [`time (${SITE_TIME_ZONE})`, "unix_ts", "pv_w", "load_w", "grid_w (+import/-export)", "battery_w (+discharge/-charge)", "soc_%"];
      rows = points.map((p) => [siteDateTime(p.ts), p.ts, p.gen_power, p.use_power, p.grid_power, p.batt_power, p.soc]);
    } else {
      const k = range === "month" ? "day" : "month";
      head = [k, "pv_kwh", "load_kwh", "grid_import_kwh", "grid_export_kwh", "battery_charge_kwh", "battery_discharge_kwh"];
      rows = points.map((p) => [p[k], p.gen, p.use, p.buy, p.sell, p.charge, p.discharge]);
    }
    if (range === "day" && totals) {
      // separate, explicitly-headed kWh block — never under the power columns
      rows.push([], ["day_totals_kwh", "pv_kwh", "load_kwh", "grid_import_kwh", "grid_export_kwh", "battery_charge_kwh", "battery_discharge_kwh"]);
      rows.push([dateKey(ref), totals.gen, totals.use, totals.buy, totals.sell, totals.charge ?? "", totals.discharge ?? ""]);
    }
    const csv = "\ufeff" + [head, ...rows].map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a"); a.href = url; a.download = `deye-${range}${noon ? "-noon" : ""}-${dateKey(ref)}${stationId != null ? `-st${stationId}` : ""}.csv`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };

  // Only show the battery section when the system actually has a battery in this
  // period — fixes the year (now carries charge/discharge) and hides it for on-grid.
  const battActive = range === "day"
    ? (!!(periodTotals && ((periodTotals.charge || 0) > 0.05 || (periodTotals.discharge || 0) > 0.05))
      || (points || []).some((p) => Math.abs(Number(p.batt_power) || 0) > 15 || (Number(p.soc) || 0) > 0.5))
    : ((periodTotals?.charge || 0) + (periodTotals?.discharge || 0)) > 0.1;

  const fmt = (v: number) => formatNumber(v, 1);
  // peak of a day series → {value, ts}; null when flat/empty
  const peak = (k: string) => {
    let bi = -1, bv = -Infinity;
    (points || []).forEach((p, i) => { const v = Number(p[k]) || 0; if (v > bv) { bv = v; bi = i; } });
    return bi < 0 ? null : { v: bv, ts: (points as any[])[bi].ts as number };
  };
  // best row in a month/year series → {value, label}
  const bestRow = (k: string, lab: (p: any) => string) => {
    let bi = -1, bv = -Infinity;
    (points || []).forEach((p, i) => { const v = Number(p[k]) || 0; if (v > bv) { bv = v; bi = i; } });
    return bi < 0 || bv <= 0 ? null : { v: bv, label: lab((points as any[])[bi]) };
  };

  const dayXLabels = range === "day" && points?.length
    ? [siteClock(points[0].ts), siteClock(points[Math.floor(points.length / 2)].ts), siteClock(points[points.length - 1].ts)]
    : [];

  function sections() {
    if (!points || !points.length) return null;
    if (range === "day") {
      const kw = (k: string) => points!.map((p) => (Number(p[k]) || 0) / 1000);
      const pGen = peak("gen_power"), pUse = peak("use_power"), pBuy = peak("grid_power");
      const maxSoc = Math.round(Math.max(0, ...points!.map((p) => Number(p.soc) || 0)));
      return (
        <>
          <MetricSection icon={<IconSun className="w-5 h-5" />} title={historyViewCopy.production} accent="var(--color-pv)" soft="var(--color-pv-soft)"
            value={totals ? fmt(totals.gen) : undefined} unit={historyViewCopy.energyUnit}
            caption={pGen && pGen.v > 5 ? <>{historyViewCopy.peakGeneration + " "}<b>{fmt(pGen.v / 1000)} {powerUnits.kw}</b>{" " + historyViewCopy.at + " "}{siteClock(pGen.ts)}{" " + historyViewCopy.timeSuffix}</> : historyViewCopy.noGeneration}>
            <LineMini values={kw("gen_power")} color="var(--color-pv)" xLabels={dayXLabels} unit={powerUnits.kw} markPeak />
          </MetricSection>

          <MetricSection icon={<IconHouse className="w-5 h-5" />} title={historyViewCopy.consumption} accent="var(--color-use)" soft="var(--color-use-soft)"
            value={totals ? fmt(totals.use) : undefined} unit={historyViewCopy.energyUnit}
            caption={pUse ? <>{historyViewCopy.peakLoad + " "}<b>{fmt(pUse.v / 1000)} {powerUnits.kw}</b>{" " + historyViewCopy.at + " "}{siteClock(pUse.ts)}{" " + historyViewCopy.timeSuffix}</> : undefined}>
            <LineMini values={kw("use_power")} color="var(--color-use)" xLabels={dayXLabels} unit={powerUnits.kw} markPeak />
          </MetricSection>

          <MetricSection icon={<IconGrid className="w-5 h-5" />} title={historyViewCopy.grid} accent="var(--color-grid)" soft="var(--color-grid-soft)"
            value={totals ? fmt(totals.buy) : undefined} unit={historyViewCopy.gridImport}
            sub={totals ? historyViewCopy.exported(fmt(totals.sell)) : undefined}
            caption={pBuy && pBuy.v > 20
              ? <>{historyViewCopy.peakImport + " "}<b>{fmt(pBuy.v / 1000)} {powerUnits.kw}</b>{" " + historyViewCopy.at + " "}{siteClock(pBuy.ts)}{" " + historyViewCopy.timeSuffix}{totals && totals.sell > 0.05 ? historyViewCopy.exportedBullet(fmt(totals.sell)) : ""}</>
              : historyViewCopy.noGridImport}>
            <LineMini values={kw("grid_power")} color="var(--color-grid)" xLabels={dayXLabels} unit={powerUnits.kw} />
          </MetricSection>

          {battActive && (
            <MetricSection icon={<IconBattery className="w-5 h-5" />} title={historyViewCopy.battery} accent="var(--color-batt)" soft="var(--color-batt-soft)"
              value={String(lastSoc)} unit="%"
              caption={<>{historyViewCopy.maxCharge + " "}<b>{maxSoc}%</b>{totals ? historyViewCopy.chargeDischarge(fmt(totals.charge), fmt(totals.discharge)) : ""}</>}
              legend={[[historyViewCopy.batteryPower, "var(--color-batt)"], [historyViewCopy.batteryPercent, "#0b6b48"]]}>
              <LineMini values={kw("batt_power")} color="var(--color-batt)" xLabels={dayXLabels} unit={powerUnits.kw}
                secondary={{ values: points!.map((p) => Number(p.soc) || 0), color: "#0b6b48", max: 100 }} />
            </MetricSection>
          )}
        </>
      );
    }
    // month / year — energy bars
    const per = range === "month" ? historyViewCopy.bucketDay : historyViewCopy.bucketMonth;
    const labFn = range === "month" ? (p: any) => historyViewCopy.dayPrefix + String(p.day || "").slice(8) : (p: any) => historyViewCopy.monthPrefix + String(p.month || "").slice(5);
    const labels = points.map((p) => range === "month" ? String(p.day || "").slice(8) : String(p.month || "").slice(5));
    const col = (k: string) => points!.map((p) => Number(p[k]) || 0);
    const n = points.length || 1;
    const avg = (k: string) => sum(k) / n;
    const bGen = bestRow("gen", labFn), bUse = bestRow("use", labFn);
    return (
      <>
        <MetricSection icon={<IconSun className="w-5 h-5" />} title={historyViewCopy.production} accent="var(--color-pv)" soft="var(--color-pv-soft)"
          value={fmt(sum("gen"))} unit={historyViewCopy.energyUnit}
          caption={<>{historyViewCopy.average}{per}{historyViewCopy.perBucket + " "}<b>{fmt(avg("gen"))}{" " + historyViewCopy.energyUnit}</b>{bGen ? historyViewCopy.peak(bGen.label, fmt(bGen.v)) : ""}</>}>
          <BarChart labels={labels} series={[{ color: "var(--color-pv)", data: col("gen") }]} />
        </MetricSection>

        <MetricSection icon={<IconHouse className="w-5 h-5" />} title={historyViewCopy.consumption} accent="var(--color-use)" soft="var(--color-use-soft)"
          value={fmt(sum("use"))} unit={historyViewCopy.energyUnit}
          caption={<>{historyViewCopy.average}{per}{historyViewCopy.perBucket + " "}<b>{fmt(avg("use"))}{" " + historyViewCopy.energyUnit}</b>{bUse ? historyViewCopy.peak(bUse.label, fmt(bUse.v)) : ""}</>}>
          <BarChart labels={labels} series={[{ color: "var(--color-use)", data: col("use") }]} />
        </MetricSection>

        <MetricSection icon={<IconGrid className="w-5 h-5" />} title={historyViewCopy.grid} accent="var(--color-grid)" soft="var(--color-grid-soft)"
          value={fmt(sum("buy"))} unit={historyViewCopy.gridImport} sub={historyViewCopy.exported(fmt(sum("sell")))}
          caption={<>{historyViewCopy.totalImport + " "}<b>{fmt(sum("buy"))}</b>{" " + historyViewCopy.totalExport + " "}<b>{fmt(sum("sell"))}</b>{" " + historyViewCopy.energyUnit}</>}
          legend={[[historyViewCopy.importLegend, "var(--color-grid)"], [historyViewCopy.exportLegend, "var(--color-warn)"]]}>
          <BarChart labels={labels} series={[{ color: "var(--color-grid)", data: col("buy") }, { color: "var(--color-warn)", data: col("sell") }]} />
        </MetricSection>

        {battActive && (
          <MetricSection icon={<IconBattery className="w-5 h-5" />} title={historyViewCopy.battery} accent="var(--color-batt)" soft="var(--color-batt-soft)"
            value={fmt(sum("charge"))} unit={historyViewCopy.charge} sub={historyViewCopy.discharged(fmt(sum("discharge")))}
            caption={<>{historyViewCopy.totalCharge + " "}<b>{fmt(sum("charge"))}</b>{" " + historyViewCopy.totalDischarge + " "}<b>{fmt(sum("discharge"))}</b>{" " + historyViewCopy.energyUnit}</>}
            legend={[[historyViewCopy.chargeLegend, "var(--color-batt)"], [historyViewCopy.dischargeLegend, "#8fd8bf"]]}>
            <BarChart labels={labels} series={[{ color: "var(--color-batt)", data: col("charge") }, { color: "#8fd8bf", data: col("discharge") }]} />
          </MetricSection>
        )}
      </>
    );
  }

  // The all-in-one comparison — the PRIMARY view (always shown on top).
  function overview() {
    if (!points || !points.length) return null;
    if (range === "day") return <div className="mt-3"><PowerProfile points={points} bounds={noon ? [noonStart(ref), noonEnd(ref)] : siteDayBounds(dateKey(ref))} key={`${dateKey(ref)}-${dayWin}`} /></div>;
    return (
      <div className={`${plate} p-4 mt-3`}>
        <BarChart
          labels={points.map((p) => range === "month" ? String(p.day || "").slice(8) : String(p.month || "").slice(5))}
          series={[{ color: "var(--color-pv)", data: points.map((p) => Number(p.gen) || 0) }, { color: "var(--color-use)", data: points.map((p) => Number(p.use) || 0) }]} />
        <Legend items={[[historyViewCopy.productionLegend, "var(--color-pv)"], [historyViewCopy.consumptionLegend, "var(--color-use)"]]} />
      </div>
    );
  }

  function energyTotals(t: HistTotals) {
    const metrics: [string, number | undefined][] = [
      [historyViewCopy.generated, t.gen], [historyViewCopy.used, t.use], [historyViewCopy.bought, t.buy],
      (t.sell || 0) > 0.5 ? [historyViewCopy.sold, t.sell] : [historyViewCopy.batteryOut, t.discharge],
    ];
    return (
      <div className="grid grid-cols-4 gap-2 text-center">
        {metrics.map(([label, value]) => (
          <div key={label}>
            <div className="text-[11.5px] text-muted">{label}</div>
            <div className="text-[16px] font-extrabold tabnum leading-tight">{formatNumber(value || 0, range === "day" ? 1 : 0)}</div>
            <div className="text-[10.5px] text-muted">{historyViewCopy.energyUnit}</div>
          </div>
        ))}
      </div>
    );
  }

  return (
    <>
      <div className="ios-seg sticky-seg" role="group" aria-label={historyViewCopy.range}>
        {TABS.map((t) => (
          <button key={t.k} onClick={() => changeRange(t.k)} aria-pressed={range === t.k}
            className={range === t.k ? "on" : ""}>
            {t.label}
          </button>
        ))}
      </div>

      {range === "lifetime" ? (
        <LifetimeView active={active && range === "lifetime"} resident={resident} />
      ) : (
        <>
          {/* date navigator */}
          <div className="flex items-center justify-between mt-3.5">
            <button onClick={() => shift(-1)} aria-label={historyViewCopy.previous} className="w-11 h-11 rounded-full grid place-items-center text-title active:bg-line transition-colors">
              <IconChevron className="w-6 h-6 rotate-180" />
            </button>
            <div className="font-bold text-[16px]">{label}</div>
            <button onClick={() => shift(1)} disabled={atNow} aria-label={historyViewCopy.next} className={`w-11 h-11 rounded-full grid place-items-center transition-colors ${atNow ? "text-line" : "text-title active:bg-line"}`}>
              <IconChevron className="w-6 h-6" />
            </button>
          </div>

          {/* day-window toggle — same segmented-control language as the range tabs */}
          {range === "day" && (
            <div className="ios-seg mt-3" role="group" aria-label={historyViewCopy.dayWindow}>
              {([["mid", historyViewCopy.fullDay], ["noon", historyViewCopy.noonWindow]] as const).map(([w, lab]) => (
                <button key={w} onClick={() => dayWin !== w && changeDayWin(w)} aria-pressed={dayWin === w}
                  className={dayWin === w ? "on" : ""}>
                  {lab}
                </button>
              ))}
            </div>
          )}

          {points === null ? (
            <div className="skeleton h-[280px] rounded-[20px] mt-3" />
          ) : points.length === 0 ? (
            totals
              ? <div className={`${cardP} mt-3`}>{energyTotals(totals)}</div>
              : <div className={`${plate} p-4 mt-3`}><p className="text-center text-muted py-12">{historyViewCopy.noData}</p></div>
          ) : (
            <>
              {/* what this period means for you — money + carbon up top */}
              {periodTotals && (saved != null || co2 != null || range !== "day") && (
                <div className={`${cardP} mt-3`}>
                <div className="flex items-center gap-4">
                  {saved != null && <div className="flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[12.5px] text-body">{saved != null && saved < -0.5 ? historyViewCopy.netCost(spanWord) : historyViewCopy.savings(spanWord)}</span>
                      <InfoTip text={historyViewCopy.savingsInfo(settings.rate, settings.sellRate > 0 ? historyViewCopy.revenue(settings.sellRate) : "")} />
                    </div>
                    <div className={`text-[26px] font-extrabold tabnum leading-none mt-0.5 ${saved != null && saved < -0.5 ? "text-warn" : "text-secondary"}`}>{savingsLabel(saved).text}</div>
                  </div>}
                  {co2 != null && <div className="text-right">
                    <div className="text-[12.5px] text-body">{historyViewCopy.carbon}</div>
                    <div className="text-[18px] font-extrabold tabnum leading-none mt-0.5" style={{ color: "#18a673" }}>{Math.round(co2)}<span className="text-[12px] text-body font-semibold ml-1">{historyViewCopy.kilograms}</span></div>
                  </div>}
                </div>
                {projSaved != null && <div className="text-[13px] text-body mt-1.5 tabnum">{historyViewCopy.monthEstimate}{formatMoney(projSaved)}</div>}
                {range !== "day" && (
                  <div className="mt-3.5 pt-3 border-t border-black/[.06]">{energyTotals(periodTotals)}</div>
                )}
                </div>
              )}
              {compare && (compare.gen.prev > 0 || compare.use.prev > 0) && (
                <div className={`${cardP} mt-3`}>
                  <div className="flex items-center gap-1.5 mb-2">
                    <span className="text-[12.5px] text-body">{historyViewCopy.compare + " "}{compare.label}</span>
                    <InfoTip text={historyViewCopy.compareInfo(compare.label)} />
                  </div>
                  <div className={`grid gap-2 text-center ${hasTariff(settings) ? "grid-cols-4" : "grid-cols-3"}`}>
                    {([
                      [historyViewCopy.generated, compare.gen, true], [historyViewCopy.used, compare.use, null], [historyViewCopy.bought, compare.buy, false],
                    ] as [string, { now: number; prev: number; pct: number | null }, boolean | null][]).map(([lab, v, goodUp]) => (
                      <div key={lab}>
                        <div className="text-[11.5px] text-muted">{lab}</div>
                        <div className={`text-[16px] font-extrabold tabnum leading-tight ${v.pct == null ? "text-body" : goodUp == null ? "text-title" : (v.pct >= 0) === goodUp ? "text-ok" : "text-warn"}`}>
                          {v.pct == null ? historyViewCopy.energyChange(v.now - v.prev >= 0 ? "+" : "−", Math.abs(v.now - v.prev).toFixed(0)) : `${v.pct > 0 ? "+" : ""}${v.pct}%`}
                        </div>
                        <div className="text-[10.5px] text-muted tabnum">{historyViewCopy.previousValue + " "}{v.prev.toFixed(0)}</div>
                      </div>
                    ))}
                    {hasTariff(settings) && <div>
                      <div className="text-[11.5px] text-muted">{historyViewCopy.saved}</div>
                      <div className={`text-[16px] font-extrabold tabnum leading-tight ${compare.saved.now - compare.saved.prev >= 0 ? "text-ok" : "text-warn"}`}>
                        {compare.saved.now - compare.saved.prev >= 0 ? "+" : "−"}{formatMoney(Math.abs(compare.saved.now - compare.saved.prev))}
                      </div>
                      <div className="text-[10.5px] text-muted tabnum">{historyViewCopy.previousValue} {compare.saved.prev < 0 ? "−" : ""}{formatMoney(Math.abs(compare.saved.prev))}</div>
                    </div>}
                  </div>
                </div>
              )}
              {noonSummary && (() => {
                const nightPending = isCurrent && Date.now() / 1000 < siteHourStart(dateKey(ref), 18, SITE_TIME_ZONE);
                const row = (kind: "day" | "night") => {
                  const day = kind === "day";
                  return (
                    <div className="flex items-center gap-3 py-3">
                      <span className="w-10 h-10 rounded-full grid place-items-center shrink-0" style={{ background: day ? "#fff4dc" : "#ebe9fe", color: day ? "#d97706" : "#4f46e5" }}>
                        {day
                          ? <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="12" cy="12" r="4.2" /><path d="M12 2.5v2.4M12 19.1v2.4M2.5 12h2.4M19.1 12h2.4M5.2 5.2l1.7 1.7M17.1 17.1l1.7 1.7M18.8 5.2l-1.7 1.7M6.9 17.1l-1.7 1.7" /></svg>
                          : <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round"><path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z" /></svg>}
                      </span>
                      <div className="flex-1 min-w-0">
                        <div className="text-[16px] font-bold text-title leading-tight">{day ? historyViewCopy.daytime : historyViewCopy.nighttime} <span className="text-[13px] font-medium text-muted">{day ? "06:00–18:00" : "18:00–06:00"}</span></div>
                        <div className="text-[13px] text-body mt-0.5 tabnum">
                          {day ? <>{historyViewCopy.generationDetail + " "}{formatNumber(noonSummary.gen, 1)}{" " + historyViewCopy.importDetail + " "}{formatNumber(noonSummary.dayBuy, 1)}{" " + historyViewCopy.energyUnit}</>
                            : nightPending ? historyViewCopy.nightPending : <>{historyViewCopy.fromBattery + " "}{formatNumber(noonSummary.nightBatt, 1)}{" " + historyViewCopy.importDetail + " "}{formatNumber(noonSummary.nightBuy, 1)}{" " + historyViewCopy.energyUnit}</>}
                        </div>
                      </div>
                      {!(kind === "night" && nightPending) && (
                        <div className="text-right shrink-0">
                          <div className="text-[22px] font-extrabold tabnum leading-none">{formatNumber(day ? noonSummary.dayUse : noonSummary.nightUse, 1)}</div>
                          <div className="text-[12px] text-muted mt-0.5">{historyViewCopy.usedEnergy}</div>
                        </div>
                      )}
                    </div>
                  );
                };
                return (
                  <div className={`${cardP} mt-3`}>
                    <div className="flex items-center gap-1.5">
                      <span className="font-bold text-[17px] text-title">{historyViewCopy.dayVsNight}</span>
                      <InfoTip text={historyViewCopy.dayVsNightInfo} />
                    </div>
                    {!nightPending && (
                      <>
                        {/* share of the window's use: day amber | night indigo, labels outside so 100/0 still reads */}
                        <div className="h-2.5 rounded-full overflow-hidden flex mt-3 bg-[#ebe9fe]">
                          <div className="h-full rounded-full transition-[width] duration-700" style={{ width: `${noonSummary.dayPct}%`, background: "#f5a623" }} />
                        </div>
                        <div className="flex justify-between text-[12.5px] font-semibold mt-1.5 tabnum">
                          <span style={{ color: "#b45309" }}>{historyViewCopy.daytime + " "}{noonSummary.dayPct}%</span>
                          <span style={{ color: "#4f46e5" }}>{historyViewCopy.nighttime + " "}{100 - noonSummary.dayPct}%</span>
                        </div>
                      </>
                    )}
                    <div className="mt-1 divide-y divide-black/[.06]">{row("day")}{row("night")}</div>
                  </div>
                );
              })()}
              {overview()}
              {range === "year" && <YearInsights year={ref.getUTCFullYear()} points={points} prevPoints={prev ? prev.points : null} todayGen={todayGen} primary={isPrimary} />}
              {/* per-metric breakdown — folded by default, tap to expand */}
              <Collapsible variant="bare" title={historyViewCopy.byMetric} subtitle={historyViewCopy.byMetricDetail}>
                {sections()}
              </Collapsible>
              {!resident && <button onClick={exportCsv} className="mt-3 w-full flex items-center justify-center gap-2 min-h-11 px-3 py-2 rounded-2xl bg-canvas text-body text-[14px] font-semibold active:scale-[.99] transition-transform">{historyViewCopy.downloadPrefix}{range === "day" ? historyViewCopy.everyFiveMinutes : range === "month" ? historyViewCopy.daily : historyViewCopy.monthly}{historyViewCopy.downloadSuffix}</button>}
            </>
          )}

          {insights.length > 0 && (
            <>
              <h2 className={h2Mid}>{historyViewCopy.insights}</h2>
              <InsightList items={insights} />
            </>
          )}
        </>
      )}
    </>
  );
}
