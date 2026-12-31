/* The Now screen keeps the same card slots for current and cached readings. */
import type { Day } from "../../../shared/contract";
import { dayOf } from "../../domain/format";
import type { NowState } from "../../domain/now";
import { useI18n } from "../../i18n/useI18n";
import type { Contact } from "../../live/link";
import { Card } from "../../ui/Card";
import { ChartPlaceholder } from "../../ui/Placeholder";
import { Empty } from "../../ui/States";
import { DayActivity } from "../day/DayActivity";
import { PowerFlow } from "./PowerFlow";
import { StatusHero } from "./StatusHero";

function TodayCard({ day, now, contact }: { day: Day | null; now: number; contact: Contact }) {
  const {
    t: msg,
    format: { dayLabel },
  } = useI18n();
  const date = dayOf(now);
  if (day?.date === date) return <DayActivity day={day} now={now} live />;
  return (
    <Card title={msg("common.today")} aside={dayLabel(date)}>
      {contact === "checking" ? (
        <ChartPlaceholder silent />
      ) : contact === "lost" ? (
        <Empty icon="offline">{msg("app.offlineToast")}</Empty>
      ) : (
        <Empty>{msg("day.noToday")}</Empty>
      )}
    </Card>
  );
}

export function NowScreen({
  s,
  now,
  contact,
  onRetry,
  day,
}: {
  s: NowState;
  now: number;
  contact: Contact;
  onRetry: () => Promise<unknown>;
  day: Day | null;
}) {
  // Without any reading there is only the hero, which says why.
  const showCards = contact === "checking" || s.kind !== "empty";
  return (
    <div className="layout-now">
      <div className="col">
        <StatusHero s={s} now={now} contact={contact} onRetry={onRetry} />
        {showCards && <PowerFlow s={s} contact={contact} />}
      </div>
      {showCards && (
        <div className="col">
          <TodayCard day={day} now={now} contact={contact} />
        </div>
      )}
    </div>
  );
}
