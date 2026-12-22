import { getMonth, getYear } from "../../api/endpoints";
import { PeriodChart } from "../../charts/PeriodChart";
import { share } from "../../domain/format";
import { longestOutages, monthSummary, periodKey, yearSummary } from "../../domain/period";
import { useI18n } from "../../i18n/useI18n";
import { Card } from "../../ui/Card";
import { useLoad } from "../../hooks/useLoad";
import { Duration, Meter, SplitBar, Tile, Value } from "../../ui/Measure";
import { Empty, FailedCard, LoadingCard } from "../../ui/States";

type SummaryPeriod = "month" | "year";

async function loadPeriod(kind: SummaryPeriod, date: string) {
  if (kind === "month") return { kind, points: (await getMonth(date)).points };
  return { kind, points: (await getYear(date)).points };
}

export function PeriodView({ kind, date, currentDay, live, rate }: { kind: "month" | "year"; date: string; currentDay: string; live: boolean; rate: number | null }) {
  const { t: msg, locale, format: { k0, money, tariff } } = useI18n();
  const { data, error, reload } = useLoad(`${kind}:${periodKey(kind, date)}`, () => loadPeriod(kind, date), { everyMs: live ? 10 * 60_000 : 0 });
  if (!data) return error ? <FailedCard retry={reload} /> : <LoadingCard height={360} />;

  const a = data.kind === "month"
    ? monthSummary(date, data.points, currentDay, locale)
    : yearSummary(date, data.points, currentDay, locale);
  const outShare = share(a.outMin, a.knownMin), battShare = share(a.batt, a.total);
  const ranked = longestOutages(a.items);

  return (
    <>
      <Card>
        <div className="tiles">
          <Tile icon="pylonOff" tone="batt" title={msg("common.withoutPower")}
            value={a.knownMin ? <Duration min={a.outMin} /> : "—"}
            bar={a.knownMin > 0 && <Meter value={outShare} max={1} tone="batt" />}
            caption={a.knownMin ? msg(kind === "month" ? "period.dayCoverage" : "period.monthCoverage", { share: Math.round(outShare * 100), count: a.withOutages }) : msg("period.noGrid")} />
          <Tile icon="building" tone="ok" title={msg("common.used")}
            value={a.total == null ? "—" : <Value v={k0.format(a.total)} unit={msg("unit.kwh")} />}
            bar={a.total != null && <SplitBar grid={a.total - a.batt} batt={a.batt} />}
            caption={a.total == null ? msg("period.noUsageLower") : msg("common.batteryShare", { energy: k0.format(a.batt), share: Math.round(battShare * 100) })} />
        </div>
        {rate != null && a.buy > 0 && (
          <p className="foot">{msg("period.cost", { energy: k0.format(a.buy), cost: money.format(a.buy * rate), rate: tariff.format(rate) })}</p>
        )}
        <PeriodChart kind={kind} items={a.items} />
      </Card>
      <Card title={kind === "month" ? msg("period.longestOutages") : msg("period.monthsWithOutages")} aside={kind === "month" ? msg("period.byDay") : undefined}>
        {ranked.length ? (
          <ol className="ranking">
            {ranked.map((o, i) => (
              <li key={o.label}>
                <span className="rank num">{i + 1}</span>
                <div className="ranking-main">
                  <div className="ranking-head"><span>{o.label}{o.current && <small>{msg("common.inProgress")}</small>}</span><Duration min={o.outMin ?? 0} /></div>
                  <Meter value={o.outMin} max={ranked[0].outMin} tone="batt" />
                </div>
              </li>
            ))}
          </ol>
        ) : <Empty icon={a.knownMin ? "check" : undefined}>{a.knownMin ? msg("common.noObservedOutages") : msg("period.noOutageData")}</Empty>}
      </Card>
    </>
  );
}
