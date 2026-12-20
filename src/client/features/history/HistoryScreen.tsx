import { useI18n } from "../../i18n/Locale";
/* "Історія": a day, a month or a year — summary tiles, an interactive chart and
   the outages. */
import { useState } from "preact/hooks";
import { getDay, getMonth, getYear, type Day } from "../../api/endpoints";
import { dayModel } from "../../../shared/power";
import { hourSlotsOf, share, today } from "../../domain/format";
import { longestOutages, monthSummary, periodKey, shiftPeriod, yearSummary, type Period } from "../../domain/period";
import { DayChart } from "../../charts/DayChart";
import { PeriodChart } from "../../charts/PeriodChart";
import { Card } from "../../ui/Card";
import { Segmented, Stepper } from "../../ui/Controls";
import { useLoad } from "../../ui/hooks";
import { Duration, Meter, SplitBar, Tile, Value } from "../../ui/Measure";
import { Empty, FailedCard, LoadingCard } from "../../ui/States";
import { DailyEnergyTotals, DayTiles, OutageList } from "../day/DaySummary";

const PERIODS = ["day", "month", "year"] as const;

/** `today`: the live day the shell keeps up to date. */
export function HistoryScreen({ now, rate, today: liveDay }: { now: number; rate: number | null; today: Day | null }) {
  const { t: msg, format: { dayLabelWeek, monthLabel } } = useI18n();
  const [period, setPeriod] = useState<Period>("day");
  const [date, setDate] = useState(today);
  const t = today();
  const current = periodKey(period, date) === periodKey(period, t);
  const title = period === "day" ? dayLabelWeek(date) : period === "month" ? monthLabel(date) : date.slice(0, 4);
  const choose = (p: Period) => { setPeriod(p); if (periodKey(p, date) > periodKey(p, t)) setDate(t); };

  return (
    <div className={`layout-history is-${period}`}>
      <div className="history-bar">
        <Segmented label={msg("common.period")} options={PERIODS.map((p) => [p, msg(`period.${p}`)] as const)} value={period} onChange={choose} />
        <Stepper title={title} prevLabel={msg("period.previous")} nextLabel={msg("period.next")} canNext={!current}
          onPrev={() => setDate(shiftPeriod(period, date, -1))} onNext={() => setDate(shiftPeriod(period, date, 1))} />
      </div>
      {period === "day"
        ? <DayView date={date} now={now} live={current} liveDay={liveDay} />
        : <PeriodView kind={period} date={date} live={current} rate={rate} />}
    </div>
  );
}

function DayView({ date, now, live, liveDay }: { date: string; now: number; live: boolean; liveDay: Day | null }) {
  const { t: msg } = useI18n();
  const shared = live && liveDay?.date === date ? liveDay : null;
  const loaded = useLoad(shared ? null : () => getDay(date), `day:${date}`);
  const { error, reload } = loaded;
  const data = shared ?? loaded.data;
  if (!data) return error ? <FailedCard retry={reload} /> : <LoadingCard height={360} />;
  if (!data.points.length) {
    const totals = data.totals;
    if (totals) return <Card title={msg("day.summary")}><DailyEnergyTotals totals={totals} /></Card>;
    return <Card><Empty>{live ? msg("day.noToday") : msg("day.expired")}</Empty></Card>;
  }
  const slots = hourSlotsOf(date), { starts, end } = slots;
  const m = dayModel(data.points, data.grid, starts, end, now);
  return (
    <>
      <Card>
        <DayTiles m={m} from={starts[0]} to={end} now={now} />
        <DayChart model={m} samples={data.points} slots={slots} now={now} />
      </Card>
      <OutageList m={m} from={starts[0]} to={end} now={now} />
    </>
  );
}

function PeriodView({ kind, date, live, rate }: { kind: "month" | "year"; date: string; live: boolean; rate: number | null }) {
  const { t: msg, locale, format: { k0, money, tariff } } = useI18n();
  const key = `${kind}:${periodKey(kind, date)}`;
  const month = useLoad(kind === "month" ? () => getMonth(date) : null, key, live ? 10 * 60_000 : 0);
  const year = useLoad(kind === "year" ? () => getYear(date) : null, key, live ? 10 * 60_000 : 0);
  const res = kind === "month" ? month : year;
  if (!res.data) return res.error ? <FailedCard retry={res.reload} /> : <LoadingCard height={360} />;

  const t = today();
  const a = kind === "month" ? monthSummary(date, month.data?.points ?? [], t, locale) : yearSummary(date, year.data?.points ?? [], t, locale);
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
