import type { Day } from "../../../shared/contract";
import { DayChart } from "../../charts/DayChart";
import { hourSlotsOf } from "../../domain/format";
import { useI18n } from "../../i18n/Locale";
import { dayModel } from "../../../shared/power";
import { Card } from "../../ui/Card";
import { Empty } from "../../ui/States";
import { DailyEnergyTotals, DayTiles, OutageList } from "./DaySummary";

/** The daily measurements used by both resident screens. History also shows the outage log. */
export function DayActivity({ day, now, history = false, live }: {
  day: Day; now: number; history?: boolean; live: boolean;
}) {
  const { t: msg, format: { dayLabel } } = useI18n();
  const title = msg(history ? "day.summary" : "common.today");
  const aside = history ? undefined : dayLabel(day.date);
  if (!day.points.length) {
    return (
      <Card title={title} aside={aside}>
        {day.totals ? <DailyEnergyTotals totals={day.totals} /> : <Empty>{msg(live ? "day.noToday" : "day.expired")}</Empty>}
      </Card>
    );
  }

  const slots = hourSlotsOf(day.date);
  const from = slots.starts[0];
  const model = dayModel(day.points, day.grid, slots.starts, slots.end, now);
  return (
    <>
      <Card title={title} aside={aside}>
        <DayTiles m={model} from={from} to={slots.end} now={now} />
        <DayChart model={model} samples={day.points} slots={slots} now={now} />
      </Card>
      {history && <OutageList m={model} from={from} to={slots.end} now={now} />}
    </>
  );
}
