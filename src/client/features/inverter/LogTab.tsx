import { useI18n } from "../../i18n/Locale";
/* Інвертор → Журнал: power lost / restored and inverter alarms over 7 days, by day. */
import { useState } from "preact/hooks";
import { getEvents } from "../../api/endpoints";
import type { AlertItem } from "../../domain/alerts";
import { dayOf, hhmm } from "../../domain/format";
import { Card } from "../../ui/Card";
import { Segmented } from "../../ui/Controls";
import { useLoad } from "../../ui/hooks";
import { Icon, type IconName } from "../../ui/Icon";
import { Empty, FailedCard, LoadingCard } from "../../ui/States";

type Filter = "all" | "alerts" | "events";
const FILTERS = [["all", "log.all"], ["alerts", "common.alerts"], ["events", "log.grid"]] as const;
const EMPTY = { all: "log.noEvents", alerts: "log.noAlerts", events: "log.noOutages" } as const;

interface Row { at: number; kind: "event" | "alert"; icon: IconName; tone: "ok" | "batt" | "low" | "stale"; code?: string; title: string; sub: string }

export function LogTab({ active, ended, alarmsKnown }: { active: AlertItem[]; ended: AlertItem[]; alarmsKnown: boolean }) {
  const { t: msg, format: { dur, relDay, dayLabel, whenText } } = useI18n();
  const [filter, setFilter] = useState<Filter>("all");
  const { data, error, reload } = useLoad(() => getEvents(7), "events", 5 * 60_000);
  const showGrid = filter !== "alerts", showAlarms = filter !== "events";
  const waitingForGrid = showGrid && !data;
  const unknownAlarms = showAlarms && !alarmsKnown;

  const rows: Row[] = [
    ...(showGrid ? data?.events ?? [] : []).map((e): Row => e.kind === "lost"
      ? { at: e.at, kind: "event", icon: "pylonOff", tone: "batt", title: msg("log.outage"), sub: msg("log.onBattery", { charge: e.soc != null ? msg("log.chargeSuffix", { charge: Math.round(e.soc) }) : "" }) }
      : { at: e.at, kind: "event", icon: "pylon", tone: "ok", title: msg("log.restored"), sub: [e.offMin != null ? msg("log.outageDuration", { duration: dur(e.offMin) }) : null, e.soc != null ? msg("log.charge", { charge: Math.round(e.soc) }) : null].filter(Boolean).join(" · ") || msg("log.backOnGrid") }),
    ...(showAlarms ? active : []).flatMap((a): Row[] => a.source === "deye" && a.start != null ? [{
      at: a.start, kind: "alert", icon: "alert", tone: a.sev === "fault" ? "low" : "batt", code: a.code, title: a.title,
      sub: msg("log.ongoingAlarm", { type: a.sev === "fault" ? msg("alarm.fault") : msg("alarm.warning") }),
    }] : []),
    ...(showAlarms ? ended : []).flatMap((a): Row[] => a.start != null && a.end != null ? [{
      at: a.end, kind: "alert", icon: "check", tone: "stale", code: a.code, title: a.title,
      sub: msg("log.resolved", { start: whenText(a.start), duration: dur((a.end - a.start) / 60) }),
    }] : []),
  ].sort((a, b) => b.at - a.at);

  const byDay = new Map<string, Row[]>();
  for (const row of rows) {
    const day = dayOf(row.at);
    const list = byDay.get(day);
    if (list) list.push(row);
    else byDay.set(day, [row]);
  }

  return (
    <>
      <Segmented label={msg("log.filter")} options={FILTERS.map(([id, label]) => [id, msg(label)] as const)} value={filter} onChange={setFilter} />
      {waitingForGrid && (error ? <FailedCard text={msg("log.loadFailed")} retry={reload} /> : <LoadingCard />)}
      {unknownAlarms && <Card><Empty icon="offline">{msg("alarm.logUnavailable")}</Empty></Card>}
      {!waitingForGrid && !unknownAlarms && !rows.length && <Card><Empty icon="check">{msg(EMPTY[filter])}</Empty></Card>}
      {[...byDay].map(([d, list]) => {
        const rel = relDay(d);
        return (
          <Card key={d} title={rel} aside={rel !== dayLabel(d) ? dayLabel(d) : undefined}>
            <ul className="log">
              {list.map((x, i) => (
                <li key={`${x.kind}-${x.at}-${i}`}>
                  <span className="log-icon" data-tone={x.tone}><Icon name={x.icon} /></span>
                  <span className="log-text"><b>{x.code && <span className="code">{x.code}</span>}{x.title}</b><span>{x.sub}</span></span>
                  <time className="num" dateTime={new Date(x.at * 1000).toISOString()}>{hhmm(x.at)}</time>
                </li>
              ))}
            </ul>
          </Card>
        );
      })}
      {showAlarms && <p className="hint">{msg("log.help")}</p>}
    </>
  );
}
