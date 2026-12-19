import { formatCalendarDate, formatNumber } from "../lib/locale";
import { lifetimeViewCopy } from "../locales/lifetimeView";
import { useEffect, useState } from "react";
import { getTotals, type Totals } from "../lib/api";
import { hasTariff, useSettings } from "../lib/settings";
import { savingsOf, savingsLabel, co2Of, treesOf, formatMoney } from "../lib/economics";
import { cardP, plate, h2Mid } from "../lib/ui";
import { IconSun } from "../lib/icons";
import { BarChart, Legend } from "./Chart";
import { InfoTip } from "./InfoTip";
import { SettingsCard } from "./SettingsCard";

const kInt = (n: number) => formatNumber(Math.max(0, n));
const longDay = (d: string) => formatCalendarDate(d, { day: "numeric", month: "short", year: "numeric" });

function Stat({ label, value, unit, color, sub, info }: { label: string; value: string; unit?: string; color?: string; sub?: string; info?: string }) {
  return (
    <div className="bg-canvas rounded-2xl px-4 py-3.5">
      <div className="flex items-center gap-1.5">
        <span className="text-[12px] text-body">{label}</span>
        {info && <InfoTip text={info} />}
      </div>
      <div className="text-[20px] font-extrabold tabnum mt-0.5 leading-none" style={color ? { color } : undefined}>
        {value}{unit && <span className="text-[12px] text-body font-semibold ml-1">{unit}</span>}
      </div>
      {sub && <div className="text-[11.5px] text-muted mt-1">{sub}</div>}
    </div>
  );
}

export function LifetimeView({ active, resident = false }: { active: boolean; resident?: boolean }) {
  const [t, setT] = useState<Totals | null>(null);
  const [err, setErr] = useState(false);
  const { settings, raw, save } = useSettings(!resident);

  useEffect(() => {
    if (!active) return;
    setErr(false);
    getTotals().then(setT).catch(() => setErr(true));
  }, [active]);

  if (err) return <div className={`${plate} p-4 mt-3`}><p className="text-center text-muted py-12">{lifetimeViewCopy.error}</p></div>;
  if (!t) return <div className="skeleton h-[320px] rounded-[20px] mt-3" />;
  if (!t.days) return <div className={`${plate} p-4 mt-3`}><p className="text-center text-muted py-12">{lifetimeViewCopy.noData}<br />{lifetimeViewCopy.recording}</p></div>;

  // Headline = the inverter's own lifetime meter (may predate this app). The
  // impact tiles below are ALL computed over the same recorded period (t.gen /
  // t.use / t.buy since firstDay) so ฿ and CO₂ sit side by side on equal terms.
  const production = t.genTotal > 0 ? t.genTotal : t.gen;       // lifetime kWh (meter)
  const co2 = co2Of(t.gen, settings);                            // recorded period
  const trees = treesOf(co2);
  const saved = savingsOf({ use: t.use, buy: t.buy, sell: t.sell }, settings); // recorded period

  // payback (only when the user entered a system cost)
  const cost = settings.systemCost;
  const yearsElapsed = Math.max(t.days / 365, 0.05);
  const annual = saved / yearsElapsed;
  const paid = hasTariff(settings) && cost && cost > 0;
  const pct = paid ? Math.max(0, Math.min(100, (saved / cost!) * 100)) : 0; // clamped: net-cost periods can't go negative width
  const yearsLeft = paid && annual > 0 && saved < cost! ? (cost! - saved) / annual : null; // null = no positive savings rate yet

  const years = (t.years || []).filter((y) => y.gen > 0 || y.use > 0);

  return (
    <>
      {/* headline — lifetime production */}
      <section className={`${cardP} mt-3 text-center`}>
        <span className="inline-grid place-items-center w-12 h-12 rounded-2xl mx-auto" style={{ background: "var(--color-pv-soft)", color: "var(--color-pv)" }}>
          <IconSun className="w-7 h-7" />
        </span>
        <div className="text-[13px] text-body mt-2.5">{lifetimeViewCopy.totalProduction}</div>
        <div className="text-[40px] font-extrabold tabnum leading-none mt-1 text-pv-high">{kInt(production)}<span className="text-[16px] text-body font-bold ml-1.5">{lifetimeViewCopy.energyUnit}</span></div>
        {t.firstDay && <div className="text-[12.5px] text-muted mt-2">{lifetimeViewCopy.since + " "}{longDay(t.firstDay)}{" " + lifetimeViewCopy.total + " "}{kInt(t.days)}{" " + lifetimeViewCopy.days}</div>}
      </section>

      {/* impact stats */}
      {(hasTariff(settings) || settings.co2Factor > 0) && <div className="grid grid-cols-2 gap-2.5 mt-3">
        {hasTariff(settings) && <Stat label={`${savingsLabel(saved).label}${t.firstDay ? lifetimeViewCopy.sinceStart : lifetimeViewCopy.overall}`} value={savingsLabel(saved).text} color={savingsLabel(saved).negative ? "var(--color-warn)" : "var(--color-secondary)"} sub={lifetimeViewCopy.tariff(settings.rate)}
          info={lifetimeViewCopy.savingsInfo(t.firstDay ? longDay(t.firstDay) : "-", settings.rate, settings.sellRate > 0 ? lifetimeViewCopy.revenue(settings.sellRate) : "")} />}
        {settings.co2Factor > 0 && <Stat label={lifetimeViewCopy.carbon(t.firstDay ? lifetimeViewCopy.sinceStart : "")} value={kInt(co2)} unit={lifetimeViewCopy.kilograms} color="#18a673" sub={lifetimeViewCopy.trees(kInt(trees))}
          info={lifetimeViewCopy.carbonInfo(kInt(t.gen), settings.co2Factor)} />}
      </div>}

      {/* payback — only when a system cost is set */}
      {paid && (
        <section className={`${cardP} mt-3`}>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <span className="font-bold text-[16px] text-title">{lifetimeViewCopy.payback}</span>
              <InfoTip text={lifetimeViewCopy.paybackInfo} />
            </div>
            <div className="text-[15px] font-extrabold tabnum text-secondary">{Math.round(pct)}%</div>
          </div>
          <div className="h-2.5 rounded-full bg-canvas mt-2.5 overflow-hidden">
            <div className="h-full rounded-full transition-[width] duration-700" style={{ width: `${pct}%`, background: "linear-gradient(90deg,#34d399,#059669)" }} />
          </div>
          <div className="text-[13px] text-body mt-2.5 leading-snug">
            {saved >= cost!
              ? <>{lifetimeViewCopy.paidBack + " "}{formatMoney(saved - cost!)}{" " + lifetimeViewCopy.paidBackSuffix}</>
              : yearsLeft == null
                ? <>{lifetimeViewCopy.noPayback}</>
                : <>{lifetimeViewCopy.recovered + " "}{formatMoney(saved)}{" " + lifetimeViewCopy.of + " "}{formatMoney(cost!)}{" " + lifetimeViewCopy.remaining + " "}{formatNumber(yearsLeft, 1)}{" " + lifetimeViewCopy.years + " "}{formatMoney(annual)}{lifetimeViewCopy.perYear}</>}
          </div>
        </section>
      )}

      {/* per-year production vs use */}
      {years.length > 0 && (
        <>
          <h2 className={h2Mid}>{lifetimeViewCopy.annual}</h2>
          <div className={`${plate} p-4`}>
            <BarChart labels={years.map((y) => y.year)} series={[
              { color: "var(--color-pv)", data: years.map((y) => y.gen) },
              { color: "var(--color-use)", data: years.map((y) => y.use) },
            ]} />
            <Legend items={[[lifetimeViewCopy.productionLegend, "var(--color-pv)"], [lifetimeViewCopy.consumptionLegend, "var(--color-use)"]]} />
          </div>
        </>
      )}

      {/* economics editor — drives every ฿ figure in the app */}
      {!resident && <SettingsCard raw={raw} onSave={save} />}
      <a href="/api/export?range=all" download className="mt-3 flex items-center justify-center gap-2 min-h-11 px-3 py-2 text-center rounded-2xl bg-canvas text-body text-[14px] font-semibold active:scale-[.99] transition-transform">{lifetimeViewCopy.download}</a>
    </>
  );
}
