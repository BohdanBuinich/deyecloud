/* Inverter alerts: the overview card and one expandable row. */
import { MINUTE_S } from "../../../shared/durations";
import { alarmTone, hasFault, isActiveAlert, type AlertItem } from "../../domain/alerts";
import { dayOf } from "../../domain/format";
import { useI18n } from "../../i18n/useI18n";
import { Card } from "../../ui/Card";
import { Icon } from "../../ui/Icon";
import { Link } from "../../ui/Link";
import { Empty } from "../../ui/States";

const SEVERITY = { fault: "alarm.fault", warn: "alarm.warning", done: "alarm.ended" } as const;
const TONE = { fault: alarmTone(true), warn: alarmTone(false), info: "accent", done: "stale" } as const;

function AlertRow({ a, now, open }: { a: AlertItem; now: number; open?: boolean }) {
  const {
    t: msg,
    format: { dur, whenText },
  } = useI18n();
  const when =
    a.start == null
      ? null
      : msg("alarm.started", { time: whenText(a.start, dayOf(now)), duration: dur((now - a.start) / MINUTE_S) });
  const row = (
    <>
      <span className="alert-icon">
        <Icon name={a.sev === "info" ? "info" : a.sev === "done" ? "check" : "alert"} />
      </span>
      <span className="alert-text">
        <span className="alert-meta">
          {a.code && <b className="code">{a.code}</b>}
          {a.source === "diagnostics" && <span className="tag">{msg("alarm.diagnostics")}</span>}
          {a.sev !== "info" && <span>{msg(SEVERITY[a.sev])}</span>}
        </span>
        <b className="alert-title">{a.title}</b>
        {when && <span className="alert-when">{when}</span>}
      </span>
    </>
  );
  return (
    <li className="alert" data-tone={TONE[a.sev]}>
      {a.detail ? (
        <details open={open}>
          <summary className="alert-row">
            {row}
            <Icon name="chevR" className="alert-chevron" />
          </summary>
          <p className="alert-detail">{a.detail}</p>
        </details>
      ) : (
        <div className="alert-row">{row}</div>
      )}
    </li>
  );
}

export function AlertsCard({
  offline,
  alarmsKnown,
  alerts,
  ended,
  now,
  onOpenLog,
}: {
  offline: boolean;
  alarmsKnown: boolean;
  alerts: AlertItem[];
  ended: number;
  now: number;
  onOpenLog: () => void;
}) {
  const { t: msg } = useI18n();
  const active = alerts.filter(isActiveAlert).length;
  const count = active > 0 && (
    <span className="count" data-tone={alarmTone(hasFault(alerts))}>
      {msg("alarm.activeCount", { count: active })}
    </span>
  );
  if (offline)
    return (
      <Card title={msg("common.alerts")} aside={count || undefined}>
        <Empty icon="offline">{msg("alarm.stale")}</Empty>
      </Card>
    );
  return (
    <Card title={msg("common.alerts")} aside={count || undefined}>
      {alerts.length > 0 && (
        <ul className="alerts">
          {alerts.map((a, i) => (
            <AlertRow key={a.id} a={a} now={now} open={i === 0} />
          ))}
        </ul>
      )}
      {!alarmsKnown ? (
        <Empty icon="offline">{msg("alarm.logUnavailable")}</Empty>
      ) : (
        !alerts.length && (
          <div className="all-clear">
            <span className="alert-icon" data-tone="ok">
              <Icon name="check" />
            </span>
            <b>{msg("alarm.noneActive")}</b>
          </div>
        )
      )}
      <Link to={{ tab: "inverter", section: "log", filter: "alerts" }} className="row-link" onClick={onOpenLog}>
        {active ? msg("alarm.showAll") : ended ? msg("alarm.recentCount", { count: ended }) : msg("alarm.log")}
        <Icon name="chevR" />
      </Link>
    </Card>
  );
}
