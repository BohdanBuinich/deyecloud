import { formatNumber } from "../lib/locale";
import { yearInsightsCopy } from "../locales/yearInsights";
import { useEffect, useState } from "react";
import { getTotals } from "../lib/api";
import { monthStats, bestWorst, yearOverYear, projectYear } from "../lib/season";
import { siteToday } from "../lib/format";
import { cardP } from "../lib/ui";
import { InfoTip } from "./InfoTip";

const months = [yearInsightsCopy.january, yearInsightsCopy.february, yearInsightsCopy.march, yearInsightsCopy.april, yearInsightsCopy.may, yearInsightsCopy.june, yearInsightsCopy.july, yearInsightsCopy.august, yearInsightsCopy.september, yearInsightsCopy.october, yearInsightsCopy.november, yearInsightsCopy.december];
const f0 = (n: number) => formatNumber(n);
const f1 = (n: number) => formatNumber(n, 1);

// Year view: monthly kWh/day, best/worst, month-by-month vs
// last year, and a full-year projection. All from monthly roll-ups already loaded
// by HistoryView + the station's PSH-by-month (one cached /api/totals call).
export function YearInsights({ year, points, prevPoints, todayGen, primary }: { year: number; points: any[]; prevPoints: any[] | null; todayGen: number | null; primary: boolean }) {
  const [psh, setPsh] = useState<number[] | null>(null);
  useEffect(() => { if (!primary) return; let live = true; getTotals().then((t) => { if (live) setPsh(t.pshByMonth || null); }).catch(() => {}); return () => { live = false; }; }, [primary]);
  const today = siteToday();
  const cur = monthStats(points as any, year, today, todayGen);
  const prev = prevPoints && prevPoints.length ? monthStats(prevPoints as any, year - 1, today) : null;
  const partialMonths = cur.filter((s) => !s.complete && !s.running && s.coverage > 0);
  const bw = bestWorst(cur);
  const yoy = prev ? yearOverYear(cur, prev) : null;
  const proj = Number(today.slice(0, 4)) === year ? projectYear(cur, prev, psh, year, today) : null;
  const maxPerDay = Math.max(1, ...cur.map((s) => s.perDay || 0), ...(prev ? prev.map((s) => s.perDay || 0) : []));
  if (!cur.some((s) => s.perDay != null)) return null;
  return (
    <div className={`${cardP} mt-3`}>
      <div className="flex items-center gap-1.5 mb-2.5">
        <span className="font-bold text-[16px] text-title">{yearInsightsCopy.title}</span>
        <InfoTip text={yearInsightsCopy.explanation} />
      </div>
      {/* monthly kWh/day bars (this year solid, last year faint) */}
      <div className="grid grid-cols-12 gap-1 items-end h-24">
        {cur.map((s, i) => (
          <div key={s.m} className="relative h-full flex items-end justify-center gap-[2px]">
            {prev && prev[i].perDay != null && <div className="w-[38%] rounded-t-sm bg-pv/25" style={{ height: `${(prev[i].perDay! / maxPerDay) * 100}%` }} />}
            {s.perDay != null && <div className={`w-[38%] rounded-t-sm ${s.complete ? "bg-pv" : "bg-pv/60"}`} style={{ height: `${(s.perDay / maxPerDay) * 100}%` }} title={yearInsightsCopy.dailyTitle(f1(s.perDay), s.coverage, s.calendarDays)} />}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-12 gap-1 mt-1 text-[9.5px] text-muted text-center">{months.map((m) => <div key={m}>{m}</div>)}</div>
      <div className="text-[12.5px] text-body mt-3 space-y-1 leading-snug">
        {partialMonths.length > 0 && <div className="text-muted">{yearInsightsCopy.incomplete + " "}{partialMonths.map((s) => yearInsightsCopy.incompleteMonth(months[s.m - 1], s.coverage, s.calendarDays)).join(" · ")}</div>}
        {bw && <div>{yearInsightsCopy.best + " "}<b>{months[bw.best.m - 1]}</b> {f1(bw.best.perDay!)}{" " + yearInsightsCopy.lowSuffix + " "}<b>{months[bw.worst.m - 1]}</b> {f1(bw.worst.perDay!)}{" " + yearInsightsCopy.dailyEnergy}</div>}
        {yoy && yoy.pct != null && <div>{yearInsightsCopy.yearOverYear}{yoy.months}{" " + yearInsightsCopy.matchedMonths + " "}<b className={yoy.pct >= 0 ? "text-ok" : "text-warn"}>{yoy.pct > 0 ? "+" : ""}{yoy.pct}%</b></div>}
        {proj && (
          <div className="pt-1.5 mt-1.5 border-t border-line">{yearInsightsCopy.projection + " "}<b className="tabnum text-[15px] text-pv-high">~{f0(proj.total)}</b>{" " + yearInsightsCopy.energyUnit}<span className="text-muted">{" " + yearInsightsCopy.recorded + " "}{f0(proj.actual)}{" " + yearInsightsCopy.estimate + " "}{f0(proj.estimated)}{proj.basis.fromLastYear ? yearInsightsCopy.basedOnLastYear(proj.basis.fromLastYear) : ""}{proj.basis.fromGeometry ? yearInsightsCopy.basedOnGeometry(proj.basis.fromGeometry) : ""}{proj.basis.incompleteMonths ? yearInsightsCopy.incompleteCount(proj.basis.incompleteMonths) : ""})</span>
          </div>
        )}
      </div>
    </div>
  );
}
