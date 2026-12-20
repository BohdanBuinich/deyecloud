import { useI18n } from "../../i18n/Locale";
/* "Інвертор" (operator only): connection state, collection health, five sections, settings. */
import { useMemo, useState } from "preact/hooks";
import { getBatteryHealth, getDevice, type Settings } from "../../api/endpoints";
import { activeAlerts, endedAlerts, isActiveAlert } from "../../domain/alerts";
import { readInverter } from "../../domain/inverter";
import { hhmm } from "../../domain/format";
import { useLoad } from "../../ui/hooks";
import { Icon } from "../../ui/Icon";
import { Pill } from "../../ui/Measure";
import { Card } from "../../ui/Card";
import { Empty, FailedCard, LoadingCard } from "../../ui/States";
import { BatteryTab } from "./BatteryTab";
import { HealthCard } from "./HealthCard";
import { LogTab } from "./LogTab";
import { OverviewTab } from "./OverviewTab";
import { PhasesTab } from "./PhasesTab";
import { PollButton } from "./PollButton";
import { SettingsSheet } from "./SettingsSheet";
import { TrendsTab } from "./TrendsTab";

const SECTIONS = ["overview", "phases", "battery", "trends", "log"] as const;
type Section = typeof SECTIONS[number];

export function InverterScreen({ now, onLogout, onSettings }: { now: number; onLogout: () => void; onSettings: (s: Settings) => void }) {
  const { t: msg, locale } = useI18n();
  const [section, setSection] = useState<Section>("overview");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const { data: dev, error, loading, reload } = useLoad(getDevice, "device", 60_000);
  const { data: health, reload: reloadHealth } = useLoad(getBatteryHealth, "battery-health");
  const polled = () => { void reload(); void reloadHealth(); };
  const model = useMemo(() => (dev ? readInverter(dev, now, locale) : null), [dev, now, locale]);
  const alerts = useMemo(() => (dev ? activeAlerts(dev, locale) : []), [dev, locale]);
  const ended = useMemo(() => (dev ? endedAlerts(dev, locale) : []), [dev, locale]);
  const live = !!model?.live;
  const shownAlerts = live ? alerts : [];
  const alertCount = shownAlerts.filter(isActiveAlert).length;
  const faults = shownAlerts.some((a) => a.sev === "fault");

  const body = !model ? (error ? <FailedCard text={msg("inverter.loadFailed")} retry={reload} />
    : loading ? <LoadingCard height={180} /> : <Card><Empty>{msg("inverter.noReadings")}</Empty></Card>)
    : section === "overview" ? <OverviewTab m={model} alerts={shownAlerts} ended={ended.length} now={now} openLog={() => setSection("log")} />
    : section === "phases" ? <PhasesTab m={model} />
    : section === "battery" ? <BatteryTab m={model} health={health} />
    : section === "trends" ? <TrendsTab sn={model.sn} />
    : <LogTab active={alerts} ended={ended} />;

  return (
    <div className="layout-inverter">
      <div className="toolbar">
        {model ? <Pill icon={live ? "check" : "offline"} tone={live ? "ok" : "stale"}>{live ? msg("inverter.online") : msg("inverter.offline")} · {hhmm(model.collectedAt)}</Pill> : <span />}
        <span className="toolbar-actions">
          <button type="button" className="icon-btn" aria-label={msg("common.settings")} aria-haspopup="dialog" onClick={() => setSettingsOpen(true)}><Icon name="gear" /></button>
          <button type="button" className="btn-link" onClick={onLogout}><Icon name="lock" />{msg("auth.signOut")}</button>
        </span>
      </div>
      <nav className="sections" aria-label={msg("inverter.navigation")}>
        {SECTIONS.map((k) => (
          <button key={k} type="button" aria-current={section === k ? "true" : undefined}
            onClick={() => setSection(k)}>
            {msg(`common.${k}`)}
            {k === "overview" && alertCount > 0 && <>
              <span className="badge" data-tone={faults ? "low" : "batt"} aria-hidden="true">{alertCount}</span>
              <span className="sr">{msg("alarm.activeCountPrefix")}{alertCount}</span>
            </>}
          </button>
        ))}
      </nav>
      <div key={section} className={`section-body is-${model ? section : "loading"}`}>{section === "overview" && <HealthCard />}{body}</div>
      {section === "overview" && <PollButton onPolled={polled} />}
      {settingsOpen && <SettingsSheet measuredCap={health?.capKwh ?? null} onClose={() => setSettingsOpen(false)} onSaved={onSettings} />}
    </div>
  );
}
