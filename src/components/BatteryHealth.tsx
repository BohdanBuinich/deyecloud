import { formatCalendarDate, formatNumber } from "../lib/locale";
import { batteryHealthCopy } from "../locales/batteryHealth";
import { useEffect, useState } from "react";
import { getBatteryHealth, type BatteryHealth } from "../lib/api";
import { LineMini } from "./Chart";
import { cardP } from "../lib/ui";
import { InfoTip } from "./InfoTip";

const shortDay = (d: string) => formatCalendarDate(d, { day: "numeric", month: "short" });

// Measured battery health — see lib/battery.ts. Shown only when the site has a
// battery and enough discharge history to measure it; never an assumed number.
export function BatteryHealthCard() {
  const [h, setH] = useState<BatteryHealth | null | undefined>(undefined);
  useEffect(() => { let live = true; getBatteryHealth(60).then((x) => { if (live) setH(x); }).catch(() => { if (live) setH(null); }); return () => { live = false; }; }, []);
  if (!h || h.capKwh == null) return null;
  const sohTone = h.soh == null ? "text-title" : h.soh >= 90 ? "text-ok" : h.soh >= 80 ? "text-pv-high" : "text-warn";
  const drift = h.firstCapKwh && h.capKwh ? ((h.capKwh - h.firstCapKwh) / h.firstCapKwh) * 100 : null;
  const xs = h.trend.map((t) => t.capKwh);
  const xl = h.trend.length ? [shortDay(h.trend[0].day), shortDay(h.trend[Math.floor(h.trend.length / 2)].day), shortDay(h.trend[h.trend.length - 1].day)] : [];
  return (
    <div className={`${cardP} mt-3`}>
      <div className="flex items-center gap-1.5">
        <span className="font-bold text-[16px] text-title">{batteryHealthCopy.title}</span>
        <InfoTip text={batteryHealthCopy.explanation(h.lastEstimateDay ? shortDay(h.lastEstimateDay) : "-", h.ratedAh ?? "?", h.nominalV ?? "?", h.sn ? batteryHealthCopy.device(h.sn) : "", h.days, h.coverage?.withSoc ?? "?", h.coverage?.samples ?? "?", h.ambiguous ? (h.identity === "multi" ? batteryHealthCopy.multiple(h.inverters ?? "—") : batteryHealthCopy.unknownDevice) : "")} />
      </div>
      <div className="grid grid-cols-3 gap-2 mt-3 text-center">
        <div><div className={`text-[28px] font-extrabold tabnum leading-none ${sohTone}`}>{h.soh != null ? `${h.soh}%` : "—"}</div><div className="text-[11.5px] text-muted mt-1">SOH{h.ratedKwh ? batteryHealthCopy.rated(h.ratedKwh) : ""}</div></div>
        <div><div className="text-[28px] font-extrabold tabnum leading-none text-title">{formatNumber(h.capKwh, 1)}</div><div className="text-[11.5px] text-muted mt-1">{batteryHealthCopy.usable}</div></div>
        <div><div className="text-[28px] font-extrabold tabnum leading-none text-title">{h.cycles ?? "—"}</div><div className="text-[11.5px] text-muted mt-1">{batteryHealthCopy.cycles + " "}{h.days}{" " + batteryHealthCopy.days}</div></div>
      </div>
      <div className="text-[13px] text-body mt-3 leading-snug">{batteryHealthCopy.dailyDepth + " "}<b className="tabnum">{h.dod.avg ?? "—"}%</b>{" " + batteryHealthCopy.minimum + " "}<b className="tabnum">{h.dod.minSoc != null ? Math.round(h.dod.minSoc) : "—"}%</b>
        {h.dod.lowDays > 0 && <>{" " + batteryHealthCopy.belowTwenty + " "}<b className="tabnum">{h.dod.lowDays}</b>{" " + batteryHealthCopy.days}</>}
        {drift != null && Math.abs(drift) >= 2 && <><br />{batteryHealthCopy.capacity} {drift < 0 ? batteryHealthCopy.decreased : batteryHealthCopy.increased} <b className="tabnum">{formatNumber(Math.abs(drift), 1)}%</b>{" " + batteryHealthCopy.sinceStart}</>}
      </div>
      {xs.length >= 3 && (
        <div className="mt-3">
          <div className="text-[12.5px] text-muted mb-1">{batteryHealthCopy.byDay}</div>
          <LineMini values={xs} color="#7b5cf0" unit="kWh" area={false} xLabels={xl} />
        </div>
      )}
    </div>
  );
}
