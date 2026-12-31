import { useState } from "preact/hooks";
import { LOG_DAYS } from "../../../shared/contract";
import { MINUTE_MS, MINUTE_S } from "../../../shared/durations";
import { getEvents } from "../../api/endpoints";
import type { AlertItem } from "../../domain/alerts";
import { dayOf, hhmm } from "../../domain/format";
import { useI18n } from "../../i18n/useI18n";
import { Card } from "../../ui/Card";
import { Segmented } from "../../ui/Controls";
import { useLoad } from "../../hooks/useLoad";
import { Icon, type IconName } from "../../ui/Icon";
import { RowsPlaceholder } from "../../ui/Placeholder";
import { Empty, Failed } from "../../ui/States";

export type LogFilter = "all" | "alerts" | "events";
const FILTERS = [
  ["all", "log.all"],
  ["alerts", "common.alerts"],
  ["events", "log.grid"],
] as const;
const EMPTY = { all: "log.noEvents", alerts: "log.noAlerts", events: "log.noOutages" } as const;

interface LogEntry {
  id: string;
  at: number;
  icon: IconName;
  tone: "ok" | "batt" | "low" | "stale";
  code?: string;
  title: string;
  detail: string;
}

function groupByDay(entries: LogEntry[]) {
  const days = new Map<string, LogEntry[]>();
  for (const entry of entries.sort((a, b) => b.at - a.at)) {
    const day = dayOf(entry.at);
    const group = days.get(day);
    if (group) group.push(entry);
    else days.set(day, [entry]);
  }
  return days;
}

export function LogTab({
  now,
  active,
  ended,
  alarmsKnown,
  initialFilter = "all",
}: {
  now: number;
  active: AlertItem[];
  ended: AlertItem[];
  alarmsKnown: boolean;
  initialFilter?: LogFilter;
}) {
  const {
    t: msg,
    format: { dur, relDay, dayLabel, whenText },
  } = useI18n();
  const [filter, setFilter] = useState<LogFilter>(initialFilter);
  const currentDay = dayOf(now);
  const showGrid = filter !== "alerts";
  const showAlarms = filter !== "events";
  const { data, failed, reload } = useLoad("events", showGrid ? () => getEvents(LOG_DAYS) : null, {
    everyMs: 5 * MINUTE_MS,
  });
  const waitingForGrid = showGrid && !data;
  const unknownAlarms = showAlarms && !alarmsKnown;

  const entries: LogEntry[] = [];
  if (showGrid) {
    for (const event of data?.events ?? []) {
      const id = `${event.kind}-${event.at}`;
      const charge = event.soc == null ? null : Math.round(event.soc);
      if (event.kind === "lost") {
        entries.push({
          id,
          at: event.at,
          icon: "pylonOff",
          tone: "batt",
          title: msg("log.outage"),
          detail: msg("log.onBattery", { charge: charge == null ? "" : msg("log.chargeSuffix", { charge }) }),
        });
      } else {
        const details = [
          event.offMin == null ? null : msg("log.outageDuration", { duration: dur(event.offMin) }),
          charge == null ? null : msg("log.charge", { charge }),
        ];
        entries.push({
          id,
          at: event.at,
          icon: "pylon",
          tone: "ok",
          title: msg("log.restored"),
          detail: details.filter(Boolean).join(" · ") || msg("log.backOnGrid"),
        });
      }
    }
  }
  if (showAlarms) {
    for (const alarm of active) {
      if (alarm.source !== "deye" || alarm.start == null) continue;
      const fault = alarm.sev === "fault";
      entries.push({
        id: `active-${alarm.id}`,
        at: alarm.start,
        icon: "alert",
        tone: fault ? "low" : "batt",
        code: alarm.code,
        title: alarm.title,
        detail: msg("log.ongoingAlarm", { type: msg(fault ? "alarm.fault" : "alarm.warning") }),
      });
    }
    for (const alarm of ended) {
      if (alarm.start == null || alarm.end == null) continue;
      entries.push({
        id: `resolved-${alarm.id}`,
        at: alarm.end,
        icon: "check",
        tone: "stale",
        code: alarm.code,
        title: alarm.title,
        detail: msg("log.resolved", {
          start: whenText(alarm.start, currentDay),
          duration: dur((alarm.end - alarm.start) / MINUTE_S),
        }),
      });
    }
  }

  return (
    <Card title={msg("common.log")} className="log-card">
      <Segmented
        label={msg("log.filter")}
        options={FILTERS.map(([id, label]) => [id, msg(label)] as const)}
        value={filter}
        onChange={setFilter}
        className="is-quiet"
      />
      {waitingForGrid && (failed ? <Failed text={msg("log.loadFailed")} retry={reload} /> : <RowsPlaceholder />)}
      {unknownAlarms && <Empty icon="offline">{msg("alarm.logUnavailable")}</Empty>}
      {!waitingForGrid && !unknownAlarms && !entries.length && <Empty icon="check">{msg(EMPTY[filter])}</Empty>}
      {[...groupByDay(entries)].map(([day, items]) => {
        const label = relDay(day, currentDay);
        const date = dayLabel(day);
        return (
          <section key={day} className="log-day">
            <header className="log-day-head">
              <h4>{label}</h4>
              {label !== date && <time dateTime={day}>{date}</time>}
            </header>
            <ul className="log">
              {items.map(({ id, at, tone, icon, code, title, detail }) => (
                <li key={id}>
                  <span className="log-icon" data-tone={tone}>
                    <Icon name={icon} />
                  </span>
                  <span className="log-text">
                    <b>
                      {code && <span className="code">{code}</span>}
                      {title}
                    </b>
                    <span>{detail}</span>
                  </span>
                  <time className="num" dateTime={new Date(at * 1000).toISOString()}>
                    {hhmm(at)}
                  </time>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
      {showAlarms && <p className="foot">{msg("log.help")}</p>}
    </Card>
  );
}
