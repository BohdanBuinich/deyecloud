import { useI18n } from "../../i18n/Locale";
/* "Зараз": the state of power, where it comes from, and today so far. */
import type { Day } from "../../api/endpoints";
import type { NowState } from "../../domain/now";
import { dayModel } from "../../../shared/power";
import { hourSlotsOf, today } from "../../domain/format";
import { DayChart } from "../../charts/DayChart";
import { Card } from "../../ui/Card";
import { Empty, LoadingCard, Skeleton, Notice } from "../../ui/States";
import { DailyEnergyTotals, DayTiles } from "../day/DaySummary";
import { PowerFlow } from "./PowerFlow";
import { StatusHero, type Pending } from "./StatusHero";

function TodayCard({ day, now }: { day: Day | null; now: number }) {
  const { t: msg, format: { dayLabel } } = useI18n();
  const date = today();
  const slots = hourSlotsOf(date), { starts, end } = slots;
  if (!day || day.date !== date) return <Card title={msg("common.today")} aside={dayLabel(date)}><Skeleton height={320} /></Card>;
  if (!day.points.length) return <Card title={msg("common.today")} aside={dayLabel(date)}>
    {day.totals ? <DailyEnergyTotals totals={day.totals} /> : <Empty>{msg("day.noToday")}</Empty>}
  </Card>;
  const m = dayModel(day.points, day.grid, starts, end, now);
  return (
    <Card title={msg("common.today")} aside={dayLabel(date)} labelId="today-title">
      <DayTiles m={m} from={starts[0]} to={end} now={now} />
      <DayChart model={m} samples={day.points} slots={slots} now={now} />
    </Card>
  );
}

export function NowScreen({ s, now, pending, onRetry, day }: { s: NowState; now: number; pending: Pending; onRetry: () => void; day: Day | null }) {
  const { t: msg } = useI18n();
  // The first visit, before any answer: keep the places of the cards to come.
  const connecting = s.kind === "empty" && pending === "connecting";
  return (
    <div className="layout-now">
      <div className="col">
        <StatusHero s={s} now={now} pending={pending} onRetry={onRetry} />
        {s.kind === "live" && s.fault && (
          <Notice tone="low"><b>{msg("now.inverterFault")}</b>{msg("now.chargeUncertain")}</Notice>
        )}
        {pending !== "offline" && <PowerFlow s={s} />}
        {connecting && <LoadingCard height={260} />}
      </div>
      {s.kind !== "empty" ? <div className="col"><TodayCard day={day} now={now} /></div>
        : connecting && <div className="col"><LoadingCard height={420} /></div>}
    </div>
  );
}
