/* The Now screen: the state of power, where it comes from, and today so far. Cards that
   wait for the first answer already have their places, so nothing moves when it comes. */
import type { Day } from "../../../shared/contract";
import { dayOf } from "../../domain/format";
import type { NowState } from "../../domain/now";
import { useI18n } from "../../i18n/useI18n";
import type { Contact } from "../../state/link";
import { Card } from "../../ui/Card";
import { ChartPlaceholder } from "../../ui/Placeholder";
import { Empty, Notice } from "../../ui/States";
import { DayActivity } from "../day/DayActivity";
import { PowerFlow } from "./PowerFlow";
import { StatusHero } from "./StatusHero";

function TodayCard({ day, now, contact }: { day: Day | null; now: number; contact: Contact }) {
  const { t: msg, format: { dayLabel } } = useI18n();
  const date = dayOf(now);
  if (day?.date === date) return <DayActivity day={day} now={now} live />;
  return (
    <Card title={msg("common.today")} aside={dayLabel(date)}>
      {contact === "checking" ? <ChartPlaceholder silent />
        : contact === "lost" ? <Empty icon="offline">{msg("app.offlineToast")}</Empty> : <Empty>{msg("day.noToday")}</Empty>}
    </Card>
  );
}

export function NowScreen({ s, now, contact, onRetry, day }: { s: NowState; now: number; contact: Contact; onRetry: () => Promise<unknown>; day: Day | null }) {
  const { t: msg } = useI18n();
  const checking = contact === "checking";
  // Without any reading there is only the hero, which says why.
  const cards = checking || s.kind !== "empty";
  return (
    <div className="layout-now">
      <div className="col">
        <StatusHero s={s} now={now} contact={contact} onRetry={onRetry} />
        {s.kind === "live" && s.alarms.fault && (
          <Notice tone="low"><b>{msg("now.inverterFault")}</b>{msg("now.chargeUncertain")}</Notice>
        )}
        {cards && <PowerFlow s={s} checking={checking} />}
      </div>
      {cards && <div className="col"><TodayCard day={day} now={now} contact={contact} /></div>}
    </div>
  );
}
