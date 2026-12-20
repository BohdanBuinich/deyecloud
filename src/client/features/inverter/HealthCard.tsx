/* Інвертор → Огляд: whether the station is collecting, what is wrong since when, and
   whether Telegram alerts reach anyone. Shown even when the inverter cannot be read. */
import { getHealth } from "../../api/endpoints";
import { hhmm } from "../../domain/format";
import { healthView, type HealthLine } from "../../domain/health";
import { useI18n } from "../../i18n/Locale";
import { Card } from "../../ui/Card";
import { Icon } from "../../ui/Icon";
import { useLoad } from "../../ui/hooks";

export function HealthCard() {
  const { t: msg } = useI18n();
  const { data } = useLoad(getHealth, "health", 60_000);
  if (!data) return null;
  const v = healthView(data);
  const text = (l: HealthLine) => {
    const head = l.key === "health.login" ? msg(l.key, { time: hhmm(l.since), until: hhmm(l.until) }) : msg(l.key, { time: hhmm(l.since) });
    return "detail" in l && l.detail ? `${head}: ${l.detail}` : head;
  };
  return (
    <Card title={msg("health.title")} className="span-all health">
      {v.ok
        ? <div className="all-clear">
            <span className="alert-icon" data-tone="ok"><Icon name="check" /></span>
            <div><b>{msg("health.ok")}</b>{v.lastPollOk != null && <span>{msg("health.lastCollected", { time: hhmm(v.lastPollOk) })}</span>}</div>
          </div>
        : <ul className="alerts">{v.lines.map((l) => (
            <li key={l.key} className="alert" data-tone="low">
              <span className="alert-icon"><Icon name="alert" /></span>
              <span className="alert-text"><b className="alert-title">{text(l)}</b></span>
            </li>
          ))}</ul>}
      <p className="vital-note">{msg(`health.cutoff.${v.cutoff.cutoffFrom}`, { cutoff: v.cutoff.cutoffSoc })}
        {v.cutoff.cutoffFrom !== "deye" && v.cutoff.deyeRefused ? ` ${msg("health.deyeRefused")}` : ""}</p>
      <p className="vital-note">{v.alerting ? msg("health.alertsOn", { count: v.recipients }) : msg("health.alertsOff")}</p>
    </Card>
  );
}
