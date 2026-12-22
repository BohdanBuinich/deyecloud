import { useState } from "preact/hooks";
import { getDay, getSettings } from "../../api/endpoints";
import type { Day } from "../../../shared/contract";
import { dayOf } from "../../domain/format";
import { periodKey, shiftPeriod, type Period } from "../../domain/period";
import { useI18n } from "../../i18n/useI18n";
import { role } from "../../state/session";
import { Segmented, Stepper } from "../../ui/Controls";
import { useLoad } from "../../hooks/useLoad";
import { FailedCard, LoadingCard } from "../../ui/States";
import { DayActivity } from "../day/DayActivity";
import { PeriodView } from "./PeriodView";

const PERIODS = ["day", "month", "year"] as const;

export function HistoryScreen({ now, today: liveDay }: { now: number; today: Day | null }) {
  const { t: msg, format: { dayLabelWeek, monthLabel } } = useI18n();
  // The tariff is an operator setting: residents see no cost.
  const { data: settings } = useLoad("settings", role.value === "operator" ? getSettings : null);
  const [period, setPeriod] = useState<Period>("day");
  // A null selection follows the station calendar across midnight.
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const currentDay = dayOf(now);
  const date = selectedDate ?? currentDay;
  const currentKey = periodKey(period, currentDay);
  const current = periodKey(period, date) === currentKey;
  const title = period === "day" ? dayLabelWeek(date) : period === "month" ? monthLabel(date) : date.slice(0, 4);

  function step(by: -1 | 1) {
    const next = shiftPeriod(period, date, by);
    setSelectedDate(periodKey(period, next) >= currentKey ? null : next);
  }

  return (
    <div className="layout-history">
      <header className="history-bar">
        <Segmented label={msg("common.period")} options={PERIODS.map((p) => [p, msg(`period.${p}`)] as const)} value={period} onChange={setPeriod} />
        <Stepper title={title} prevLabel={msg("period.previous")} nextLabel={msg("period.next")} canNext={!current}
          onPrev={() => step(-1)} onNext={() => step(1)} />
      </header>
      <div className="history-content">
        {period === "day"
          ? <DayView date={date} now={now} live={current} liveDay={liveDay} />
          : <PeriodView kind={period} date={date} currentDay={currentDay} live={current} rate={settings?.rate ?? null} />}
      </div>
    </div>
  );
}

function DayView({ date, now, live, liveDay }: { date: string; now: number; live: boolean; liveDay: Day | null }) {
  const sharedDay = live && liveDay?.date === date ? liveDay : null;
  const { data, error, reload } = useLoad(`day:${date}`, sharedDay ? null : () => getDay(date));
  const day = sharedDay ?? data;
  if (!day) return error ? <FailedCard retry={reload} /> : <LoadingCard height={360} />;
  return <DayActivity day={day} now={now} history live={live} />;
}
