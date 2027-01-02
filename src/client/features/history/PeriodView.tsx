import type { MonthRow, YearRow } from "../../../shared/contract";
import type { Route } from "../../app/route";
import { PeriodChart } from "../../charts/PeriodChart";
import { batteryShare, used } from "../../domain/energy";
import { NO_VALUE, share } from "../../domain/format";
import { longestOutages, monthSummary, yearSummary, type PeriodItem } from "../../domain/period";
import { useI18n } from "../../i18n/useI18n";
import { Card } from "../../ui/Card";
import { Icon } from "../../ui/Icon";
import { Link } from "../../ui/Link";
import { Duration, Meter, SplitBar, Tile, Value } from "../../ui/Measure";
import { Empty } from "../../ui/States";

export type PeriodData =
  { kind: "month"; date: string; points: MonthRow[] } | { kind: "year"; date: string; points: YearRow[] };

export function PeriodView({ data, currentDay, rate }: { data: PeriodData; currentDay: string; rate: number | null }) {
  const {
    t: msg,
    locale,
    format: { k0, money, tariff },
  } = useI18n();
  const { kind, date } = data;
  const a =
    data.kind === "month"
      ? monthSummary(date, data.points, currentDay, locale)
      : yearSummary(date, data.points, currentDay, locale);
  const outShare = share(a.outMin, a.knownMin);
  const ranked = longestOutages(a.items);
  /** A month opens into its days, a year into its months. */
  const placeOf = ({ start, current }: PeriodItem): Route => ({
    tab: "history",
    period: kind === "month" ? "day" : "month",
    date: current ? null : start,
  });

  return (
    <>
      <Card>
        <div className="tiles">
          <Tile
            icon="pylonOff"
            tone="batt"
            title={msg("common.withoutPower")}
            value={a.knownMin ? <Duration min={a.outMin} /> : NO_VALUE}
            bar={a.knownMin > 0 && <Meter value={outShare} max={1} tone="batt" />}
            caption={
              a.knownMin
                ? msg(kind === "month" ? "period.dayCoverage" : "period.monthCoverage", {
                    share: Math.round(outShare * 100),
                    count: a.withOutages,
                  })
                : msg("period.noGrid")
            }
          />
          <Tile
            icon="building"
            tone="ok"
            title={msg("common.used")}
            value={!a.energy ? NO_VALUE : <Value v={k0.format(used(a.energy))} unit={msg("unit.kwh")} />}
            bar={a.energy && <SplitBar energy={a.energy} />}
            caption={
              !a.energy
                ? msg("period.noUsageLower")
                : msg("common.batteryShare", {
                    energy: k0.format(a.energy.batt),
                    share: Math.round(batteryShare(a.energy) * 100),
                  })
            }
          />
        </div>
        {rate != null && a.buy > 0 && (
          <p className="foot">
            {msg("period.cost", {
              energy: k0.format(a.buy),
              cost: money.format(a.buy * rate),
              rate: tariff.format(rate),
            })}
          </p>
        )}
        <PeriodChart kind={kind} items={a.items} placeOf={placeOf} />
      </Card>
      <Card
        title={kind === "month" ? msg("period.longestOutages") : msg("period.monthsWithOutages")}
        aside={kind === "month" ? msg("period.byDay") : undefined}
      >
        {ranked.length ? (
          <ol className="ranking">
            {ranked.map((o, i) => (
              <li key={o.label}>
                <Link to={placeOf(o)}>
                  <span className="rank num">{i + 1}</span>
                  <span className="ranking-main">
                    <span className="ranking-head">
                      <span>
                        {o.label}
                        {o.current && <small>{msg("common.inProgress")}</small>}
                      </span>
                      <Duration min={o.outMin ?? 0} />
                    </span>
                    <Meter value={o.outMin} max={ranked[0].outMin} tone="batt" />
                  </span>
                  <Icon name="chevR" />
                </Link>
              </li>
            ))}
          </ol>
        ) : (
          <Empty icon={a.knownMin ? "check" : undefined}>
            {a.knownMin ? msg("common.noObservedOutages") : msg("period.noOutageData")}
          </Empty>
        )}
      </Card>
    </>
  );
}
