/* Recorded days, months and years. The period on screen stays until the chosen one is ready. */
import { useMemo } from "preact/hooks";
import { PERIODS, type Day, type Period } from "../../../shared/contract";
import { MINUTE_MS } from "../../../shared/durations";
import { getDay, getMonth, getYear } from "../../api/endpoints";
import { adjust } from "../../app/route";
import { dayOf } from "../../domain/format";
import { periodKey, shiftPeriod } from "../../domain/period";
import { useLoad } from "../../hooks/useLoad";
import { useOutgoing } from "../../hooks/useOutgoing";
import { useSettings } from "../../hooks/useSettings";
import { useI18n } from "../../i18n/useI18n";
import { role } from "../../state/session";
import { Segmented, Stepper } from "../../ui/Controls";
import { PeriodPlaceholder } from "../../ui/Placeholder";
import { FailedCard } from "../../ui/States";
import { DayActivity } from "../day/DayActivity";
import { PeriodView, type PeriodData } from "./PeriodView";

const RELOAD_CURRENT_MS = 10 * MINUTE_MS;

type Shown = PeriodData | { kind: "day"; date: string; day: Day };

async function loadPeriod(kind: Period, date: string): Promise<Shown> {
  switch (kind) {
    case "day":
      return { kind, date, day: await getDay(date) };
    case "month":
      return { kind, date, points: (await getMonth(date)).points };
    case "year":
      return { kind, date, points: (await getYear(date)).points };
  }
}

export function HistoryScreen({
  now,
  today: liveDay,
  period,
  selected,
}: {
  now: number;
  today: Day | null;
  period: Period;
  selected: string | null;
}) {
  const {
    t: msg,
    format: { dayLabelWeek, monthLabel },
  } = useI18n();
  // The tariff is an operator setting: residents see no cost.
  const { data: settings } = useSettings(role.value === "operator");
  const currentDay = dayOf(now);
  const date = selected && selected < currentDay ? selected : currentDay;
  const currentKey = periodKey(period, currentDay);
  const current = periodKey(period, date) === currentKey;
  // Today is already here: the live link keeps it.
  const today = period === "day" && current && liveDay?.date === date ? liveDay : null;
  const { data, failed, reload } = useLoad(
    `${period}:${periodKey(period, date)}`,
    today ? null : () => loadPeriod(period, date),
    { everyMs: current && period !== "day" ? RELOAD_CURRENT_MS : 0 },
  );
  const wanted = useMemo<Shown | undefined>(
    () => (today ? { kind: "day", date, day: today } : data),
    [today, date, data],
  );
  const { shown, outgoing } = useOutgoing(wanted, failed);
  const title = period === "day" ? dayLabelWeek(date) : period === "month" ? monthLabel(date) : date.slice(0, 4);

  function step(by: -1 | 1) {
    const next = shiftPeriod(period, date, by);
    adjust({ tab: "history", period, date: periodKey(period, next) >= currentKey ? null : next });
  }

  return (
    <div className="layout-history">
      <header className="history-bar">
        <Segmented
          label={msg("common.period")}
          options={PERIODS.map((p) => [p, msg(`period.${p}`)] as const)}
          value={period}
          onChange={(next) => adjust({ tab: "history", period: next, date: selected })}
        />
        <Stepper
          title={title}
          prevLabel={msg("period.previous")}
          nextLabel={msg("period.next")}
          canNext={!current}
          onPrev={() => step(-1)}
          onNext={() => step(1)}
        />
      </header>
      <div className="history-content" data-outgoing={outgoing} aria-busy={!wanted && !failed}>
        {!shown ? (
          failed ? (
            <FailedCard retry={reload} />
          ) : (
            <PeriodPlaceholder />
          )
        ) : shown.kind === "day" ? (
          <DayActivity day={shown.day} now={now} history live={shown.date === currentDay} />
        ) : (
          <PeriodView data={shown} currentDay={currentDay} rate={settings?.rate ?? null} />
        )}
      </div>
    </div>
  );
}
