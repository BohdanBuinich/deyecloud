import { SITE_TIME_ZONE, siteClock, siteDay, siteHour, siteToday } from "../lib/format";
import { addDays, siteHourStart } from "../lib/siteTime";
import { formatNumber } from "../lib/locale";
import { weatherViewCopy } from "../locales/weatherView";
import { useForecastModel } from "../lib/useCapacity";
import { ForecastAccuracyCard } from "./ForecastAccuracy";
import { type Weather, type WeatherHour } from "../lib/api";
import { condText, solarInfo, DAYLBL, shortDate, isNightAt, hm } from "../lib/weather";
import { forecast, hourlyKwh } from "../lib/forecast";
import { WxIcon } from "../lib/wxicon";
import { card, cardP, h2Mid } from "../lib/ui";
import { IconSun } from "../lib/icons";
import { InfoTip } from "./InfoTip";
import { SunPath } from "./SunPath";
import { WeatherHero } from "./WeatherHero";
import type { SkyPhase, SkyWx } from "../lib/weather";
// Meteocons sunrise/sunset (same "fill" family as every other weather icon) so the
// markers match the hourly strip's style exactly.
import sunriseSvg from "@meteocons/svg/fill/sunrise.svg";
import sunsetSvg from "@meteocons/svg/fill/sunset.svg";

const amber = "linear-gradient(90deg,#ffd84d,#ff9d00)";

const SunMarkIcon = ({ up, className }: { up: boolean; className?: string }) => (
  <img src={up ? sunriseSvg : sunsetSvg} alt="" draggable={false} className={className} />
);

// Preview / screenshot override: /weather?sky=day|dawn|golden|dusk|night&skywx=clear|partly|cloud|rain|storm
function skyForce(): { phase?: SkyPhase; wx?: SkyWx } | undefined {
  try {
    const q = new URLSearchParams(location.search), p = q.get("sky"), x = q.get("skywx");
    const P = ["night", "dawn", "day", "golden", "dusk"], X = ["clear", "partly", "cloud", "rain", "storm"];
    const f = { phase: P.includes(p || "") ? (p as SkyPhase) : undefined, wx: X.includes(x || "") ? (x as SkyWx) : undefined };
    return f.phase || f.wx ? f : undefined;
  } catch { return undefined; }
}

export function WeatherView({ weather, capacity, isPrimary = true }: { weather: Weather | null; capacity?: number; isPrimary?: boolean }) {
  // Effective capacity for the production forecast: the station's installed kWp, or
  // — when unknown — derived from the best PV power ever produced (peakPower). Only
  // fetched (cheaply, cached) when the station never reported its capacity.
  const model = useForecastModel(capacity, isPrimary);
  const effCap = model.capKw;

  if (!weather || weather.temp == null) {
    return (
      <>
          <p className={`${cardP} mt-3 text-body`}>{weatherViewCopy.unavailable}</p>
      </>
    );
  }
  const w = weather;
  const fc = forecast(w, effCap, model.sky, model.pr); // expected kWh per available day (today included)
  const sun = w.sun;
  const rise = hm(sun?.rise), sunset = hm(sun?.set);
  const validSun = sun && rise != null && sunset != null && sunset > rise ? sun : null;
  const today = siteToday();
  const dayLabels = [today, addDays(today, 1), addDays(today, 2)];
  const dateLabel = (day: string) => DAYLBL[dayLabels.indexOf(day)] || shortDate(day);

  // Sun elevation at any clock time, interpolated from the sunrise→sunset arc, so
  // the hourly strip can show a small per-hour production estimate. 0 at night.
  const elevAt = (date: Date): number => {
    if (rise == null || sunset == null || !validSun?.arc?.length) return 0;
    const r = rise, st = sunset, t = siteHour(date.getTime() / 1000) * 60;
    if (st <= r || t <= r || t >= st) return 0;
    const idx = ((t - r) / (st - r)) * (validSun.arc.length - 1);
    const lo = Math.floor(idx), hi = Math.min(validSun.arc.length - 1, lo + 1);
    return validSun.arc[lo] + (validSun.arc[hi] - validSun.arc[lo]) * (idx - lo);
  };

  // Merge sunrise/sunset markers into the hourly strip at their real times (iOS-style).
  type HourItem = { kind: "hour"; d: Date; h: WeatherHour };
  type SunItem = { kind: "rise" | "set"; d: Date };
  const hourly: HourItem[] = (w.hourly || []).map((h) => ({ kind: "hour" as const, d: new Date(h.time), h }))
    .filter((entry) => Number.isFinite(entry.d.getTime())).slice(0, 12);
  const hourlyItems: (HourItem | SunItem)[] = [...hourly];
  if (rise != null && sunset != null && sunset > rise && hourly.length) {
    const first = hourly[0].d, last = hourly[hourly.length - 1].d;
    const day = siteDay(first.getTime() / 1000);
    for (const offset of [0, 1]) {
      const date = addDays(day, offset);
      for (const [kind, minutes] of [["rise", rise], ["set", sunset]] as const) {
        const d = new Date(siteHourStart(date, minutes / 60, SITE_TIME_ZONE) * 1000);
        if (d > first && d <= last) hourlyItems.push({ kind, d });
      }
    }
    hourlyItems.sort((a, b) => a.d.getTime() - b.d.getTime());
  }
  const nowMs = hourly[0]?.d.getTime();

  return (
    <>

      {/* hero — live sky (time of day + sun position + current weather) */}
      <WeatherHero weather={w} force={skyForce()} />

      {/* production forecast — what the panels are likely to make next */}
      {effCap > 0 && fc.length > 1 && (
        <div className={`${cardP} mt-3`}>
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl grid place-items-center shrink-0" style={{ background: "var(--color-pv-soft)", color: "var(--color-pv)" }}>
              <IconSun className="w-5 h-5" />
            </span>
            <div className="font-bold text-[16px] text-title">{weatherViewCopy.forecastTitle}</div>
            <InfoTip className="ml-1" text={weatherViewCopy.forecastInfo(formatNumber(effCap, 1))} />
          </div>
          <div className="grid grid-cols-3 gap-2.5 mt-3">
            {fc.slice(0, 3).map((f, i) => (
              <div key={i} className="bg-canvas rounded-2xl px-2 py-3 text-center">
                <div className="text-[12px] text-body">{dateLabel(f.time)}</div>
                <div className="text-[19px] font-extrabold tabnum text-pv-high mt-1">{formatNumber(f.kwh, 1)}<span className="text-[11px] text-body font-semibold ml-0.5">{weatherViewCopy.energyUnit}</span></div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* sun & solar reception */}
      {validSun && (
        <>
          {isPrimary && <ForecastAccuracyCard skyDays={model.skyDays} />}
          <h2 className={h2Mid}>{weatherViewCopy.sunTitle}</h2>
          <div className={cardP}>
            <SunPath sun={validSun} />

            <div className="mt-3 bg-pv-soft rounded-2xl px-4 py-3">
              <div className="font-bold text-[15px] text-[#9a6500]">{weatherViewCopy.peakSun + " "}{validSun.peakStart} – {validSun.peakEnd}{" " + weatherViewCopy.timeSuffix}</div>
              <div className="text-[13px] text-[#9a6500] mt-1 leading-snug">{weatherViewCopy.peakSunHint}</div>
            </div>
            <div className="grid grid-cols-2 gap-2.5 mt-3">
              <div className="bg-canvas rounded-2xl px-4 py-3 text-center">
                <div className="text-[12px] text-body leading-snug">{weatherViewCopy.peakSunHours}</div>
                <div className="text-[19px] font-extrabold tabnum mt-1 text-pv-high">≈ {validSun.psh}<span className="text-[12px] font-semibold text-body ml-1">{weatherViewCopy.hours}</span></div>
              </div>
              <div className="bg-canvas rounded-2xl px-4 py-3 text-center">
                <div className="text-[12px] text-body leading-snug">{weatherViewCopy.daylight}</div>
                <div className="text-[19px] font-extrabold tabnum mt-1">{validSun.dayHours}<span className="text-[12px] font-semibold text-body ml-1">{weatherViewCopy.hoursShort}</span></div>
              </div>
            </div>
          </div>
        </>
      )}

      {/* hourly */}
      <div className={`${h2Mid} flex items-center gap-2`}>
        <span>{weatherViewCopy.hourly}</span>
        {effCap > 0 && <InfoTip text={weatherViewCopy.hourlyInfo} />}
      </div>
      <div className="flex gap-2.5 overflow-x-auto hscroll snap-x pb-2.5 -mx-[18px] px-[18px]">
        {hourlyItems.map((it, i) =>
          it.kind === "hour" ? (
            <div key={i} className="shrink-0 snap-start w-[82px] py-3 px-2 text-center rounded-[18px] bg-white/55 border border-white/70">
              <div className="text-[13px] font-bold text-body">{it.d.getTime() === nowMs ? weatherViewCopy.now : siteClock(it.d.getTime() / 1000)}</div>
              <WxIcon cond={it.h.cond} night={isNightAt(it.h.time)} className="w-10 h-10 mx-auto my-1.5" />
              <div className="text-[17px] font-extrabold">{Math.round(it.h.tc)}°</div>
              {effCap > 0 && (() => { const kwh = hourlyKwh(elevAt(it.d), it.h.cond, effCap, model.sky); return (
                <div className="text-[10px] font-bold text-pv-high leading-none mt-1 min-h-[12px] whitespace-nowrap">{kwh > 0.05 ? weatherViewCopy.expectedHour(formatNumber(kwh, 1)) : ""}</div>
              ); })()}
              <div className="text-[11px] font-bold text-grid min-h-[14px] leading-none mt-1">{it.h.rain > 0 ? weatherViewCopy.precipitation(formatNumber(+it.h.rain, 1)) : ""}</div>
            </div>
          ) : (
            <div key={i} className="shrink-0 snap-start w-[82px] py-3 px-2 text-center rounded-[18px] bg-[#fff6e0]/85 border border-[#f3d68c]/70">
              <div className="text-[13px] font-bold text-[#9a6500]">{siteClock(it.d.getTime() / 1000)}</div>
              <SunMarkIcon up={it.kind === "rise"} className="w-10 h-10 mx-auto my-1.5" />
              <div className="text-[11px] font-bold text-[#9a6500] leading-tight min-h-[28px] flex items-center justify-center">{it.kind === "rise" ? weatherViewCopy.sunrise : weatherViewCopy.sunset}</div>
            </div>
          )
        )}
      </div>

      {/* 7 days */}
      <div className={`${h2Mid} flex items-center gap-2`}>
        <span>{weatherViewCopy.week}</span>
        {effCap > 0 && <InfoTip text={weatherViewCopy.weekInfo} />}
      </div>
      <div className={`${card} px-5`}>
        {(w.daily || []).map((d, i) => {
          const si = solarInfo(d.cond, d.swdown);
          return (
            <div key={i} className="flex items-center gap-2.5 py-3.5 border-b border-line last:border-0">
              <div className="w-[68px] font-bold text-[14px] shrink-0">{dateLabel(d.time)}</div>
              <WxIcon cond={d.cond} className="w-9 h-9 shrink-0" />
              <div className="flex-1 min-w-0">
                {/* lead with the production estimate (the headline); the icon carries the sky condition */}
                {effCap > 0 && fc[i]
                  ? <div className="text-[14px] font-extrabold tabnum text-pv-high leading-none">~{fc[i].kwh.toFixed(0)}<span className="text-[11px] text-muted font-semibold">{" " + weatherViewCopy.energyUnit}</span></div>
                  : <div className="text-[13px] text-body truncate">{condText(d.cond)}</div>}
                <div className="h-1.5 rounded-full bg-canvas mt-1.5 overflow-hidden max-w-[120px]">
                  <div className="h-full rounded-full" style={{ width: `${si.pct}%`, background: amber }} />
                </div>
              </div>
              <div className="min-w-[23px] text-right text-[12px] font-bold text-grid shrink-0">{d.rain > 0 ? `${formatNumber(+d.rain, 1)}` : "—"}</div>
              <div className="min-w-[49px] text-right text-[15px] font-extrabold shrink-0">{Math.round(d.tc_max)}°<small className="text-muted font-semibold"> {Math.round(d.tc_min)}°</small></div>
            </div>
          );
        })}
      </div>

      <p className="text-center text-muted text-[13px] mt-4">{weatherViewCopy.source + " "}{weatherViewCopy.openMeteo}</p>
    </>
  );
}
