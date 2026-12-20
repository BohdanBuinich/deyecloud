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

export function LogTab({ active, ended }: { active: AlertItem[]; ended: AlertItem[] }) {
  const { t: msg, format: { dur, relDay, dayLabel } } = useI18n();
  const [filter, setFilter] = useState<Filter>("all");
  const { data, error, reload } = useLoad(() => getEvents(7), "events", 5 * 60_000);

  const rows: Row[] = [
    ...(data?.events ?? []).map((e): Row => e.kind === "lost"
      ? { at: e.at, kind: "event", icon: "pylonOff", tone: "batt", title: msg("log.outage"), sub: msg("log.onBattery", { charge: e.soc != null ? msg("log.chargeSuffix", { charge: Math.round(e.soc) }) : "" }) }
      : { at: e.at, kind: "event", icon: "pylon", tone: "ok", title: msg("log.restored"), sub: [e.offMin != null ? msg("log.outageDuration", { duration: dur(e.offMin) }) : null, e.soc != null ? msg("log.charge", { charge: Math.round(e.soc) }) : null].filter(Boolean).join(" · ") || msg("log.backOnGrid") }),
    ...active.filter((a) => a.source === "deye" && a.start != null).map((a): Row => ({ at: a.start!, kind: "alert", icon: "alert", tone: a.sev === "fault" ? "low" : "batt", code: a.code, title: a.title, sub: msg("log.ongoingAlarm", { type: a.sev === "fault" ? msg("alarm.fault") : msg("alarm.warning") }) })),
    ...ended.filter((a) => a.start != null && a.end != null).map((a): Row => ({ at: a.start!, kind: "alert", icon: "check", tone: "stale", code: a.code, title: a.title, sub: msg("log.ended", { time: hhmm(a.end!), duration: dur((a.end! - a.start!) / 60) }) })),
  ].filter((x) => filter === "all" || (filter === "alerts" ? x.kind === "alert" : x.kind === "event")).sort((a, b) => b.at - a.at);

  const byDay = new Map<string, Row[]>();
  for (const x of rows) { const d = dayOf(x.at); byDay.set(d, [...(byDay.get(d) ?? []), x]); }

  return (
    <>
      <Segmented label={msg("log.filter")} options={FILTERS.map(([id, label]) => [id, msg(label)] as const)} value={filter} onChange={setFilter} className="span-all" />
      {!data ? (error ? <FailedCard text={msg("log.loadFailed")} retry={reload} /> : <LoadingCard />) : null}
      {data && !rows.length && <Card><Empty icon="check">{msg(EMPTY[filter])}</Empty></Card>}
      {[...byDay].map(([d, list]) => {
        const rel = relDay(d);
        return (
          <Card key={d} title={rel} aside={rel !== dayLabel(d) ? dayLabel(d) : undefined} className="span-all">
            <ul className="log">
              {list.map((x, i) => (
                <li key={`${x.at}-${i}`}>
                  <span className="log-icon" data-tone={x.tone}><Icon name={x.icon} /></span>
                  <span className="log-text"><b>{x.code && <span className="code">{x.code}</span>}{x.title}</b><span>{x.sub}</span></span>
                  <time className="num" dateTime={new Date(x.at * 1000).toISOString()}>{hhmm(x.at)}</time>
                </li>
              ))}
            </ul>
          </Card>
        );
      })}
      <p className="hint span-all">{msg("log.help")}</p>
    </>
  );
}
