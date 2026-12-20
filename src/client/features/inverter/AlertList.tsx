import { useI18n } from "../../i18n/Locale";
/* Inverter alerts: the overview card and one expandable row. */
import { isActiveAlert, type AlertItem } from "../../domain/alerts";
import { hhmm } from "../../domain/format";
import { Card } from "../../ui/Card";
import { Icon } from "../../ui/Icon";
import { Empty } from "../../ui/States";

const SEVERITY = { fault: "alarm.fault", warn: "alarm.warning", done: "alarm.ended" } as const;
const TONE = { fault: "low", warn: "batt", info: "accent", done: "stale" } as const;

function AlertRow({ a, now, open }: { a: AlertItem; now: number; open?: boolean }) {
  const { t: msg, format: { dur } } = useI18n();
  const when = a.start == null ? null : msg("alarm.started", { time: hhmm(a.start), duration: dur((now - a.start) / 60) });
  return (
    <li className="alert" data-tone={TONE[a.sev]}>
      <details open={open}>
        <summary>
          <span className="alert-icon"><Icon name={a.sev === "info" ? "info" : a.sev === "done" ? "check" : "alert"} /></span>
          <span className="alert-text">
            <span className="alert-meta">
              {a.code && <b className="code">{a.code}</b>}
              {a.source === "diagnostics" && <span className="tag">{msg("alarm.diagnostics")}</span>}
              {a.sev !== "info" && <span>{msg(SEVERITY[a.sev])}</span>}
            </span>
            <b className="alert-title">{a.title}</b>
            {when && <span className="alert-when">{when}</span>}
          </span>
          {a.detail && <Icon name="chevR" className="alert-chevron" />}
        </summary>
        {a.detail && <p className="alert-detail">{a.detail}</p>}
      </details>
    </li>
  );
}

export function AlertsCard({ live, alarmsKnown, alerts, ended, now, openLog }: { live: boolean; alarmsKnown: boolean; alerts: AlertItem[]; ended: number; now: number; openLog: () => void }) {
  const { t: msg } = useI18n();
  const faults = alerts.some((a) => a.sev === "fault");
  const active = alerts.filter(isActiveAlert).length;
  const count = active > 0 && (
    <span className="count" data-tone={faults ? "low" : "batt"}>{msg("alarm.activeCount", { count: active })}</span>
  );
  const link = (
    <button type="button" className="row-link" onClick={openLog}>
      {active ? msg("alarm.showAll") : ended ? msg("alarm.recentCount", { count: ended }) : msg("alarm.log")}
      <Icon name="chevR" />
    </button>
  );
  return (
    <Card title={msg("common.alerts")} aside={count || undefined} className="overview-alerts">
      {!live ? <Empty icon="offline">{msg("alarm.stale")}</Empty>
        : alerts.length ? <ul className="alerts">{alerts.map((a, i) => <AlertRow key={a.id} a={a} now={now} open={i === 0} />)}</ul>
        : alarmsKnown && (
          <div className="all-clear">
            <span className="alert-icon" data-tone="ok"><Icon name="check" /></span>
            <div><b>{msg("alarm.noneActive")}</b></div>
          </div>
        )}
      {live && !alarmsKnown && <Empty icon="offline">{msg("alarm.logUnavailable")}</Empty>}
      {live && link}
    </Card>
  );
}
