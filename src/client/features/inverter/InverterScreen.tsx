/* "Інвертор" (operator only): connection state, five sections, settings. */
import type { ComponentChildren } from "preact";
import { useMemo, useState } from "preact/hooks";
import { getBatteryHealth, getDevice, type Settings } from "../../api/endpoints";
import { activeAlerts, endedAlerts, isActiveAlert } from "../../domain/alerts";
import { readInverter } from "../../domain/inverter";
import { hhmm } from "../../domain/format";
import { useI18n } from "../../i18n/Locale";
import { useLoad } from "../../ui/hooks";
import { Icon } from "../../ui/Icon";
import { Pill } from "../../ui/Measure";
import { Card } from "../../ui/Card";
import { Empty, FailedCard, LoadingCard } from "../../ui/States";
import { BatteryTab } from "./BatteryTab";
import { LogTab } from "./LogTab";
import { OverviewTab } from "./OverviewTab";
import { PhasesTab } from "./PhasesTab";
import { PollButton } from "./PollButton";
import { SettingsSheet } from "./SettingsSheet";
import { TrendsTab } from "./TrendsTab";

const SECTIONS = ["overview", "phases", "battery", "trends", "log"] as const;
type Section = typeof SECTIONS[number];

function InverterHeader({ section, select, observation, alertCount, faults, onSettings, onLogout }: {
  section: Section; select: (section: Section) => void; observation: ComponentChildren;
  alertCount: number; faults: boolean; onSettings: () => void; onLogout: () => void;
}) {
  const { t: msg } = useI18n();
  return (
    <header className="inverter-head">
      <nav className="sections" aria-label={msg("inverter.navigation")}>
        {SECTIONS.map((key) => (
          <button key={key} type="button" aria-current={section === key ? "true" : undefined} onClick={() => select(key)}>
            {msg(`common.${key}`)}
            {key === "overview" && alertCount > 0 && <>
              <span className="badge" data-tone={faults ? "low" : "batt"} aria-hidden="true">{alertCount}</span>
              <span className="sr">{msg("alarm.activeCountPrefix")}{alertCount}</span>
            </>}
          </button>
        ))}
      </nav>
      <div className="inverter-tools">
        {observation}
        <button type="button" className="icon-btn" aria-label={msg("common.settings")} aria-haspopup="dialog" onClick={onSettings}><Icon name="gear" /></button>
        <button type="button" className="btn-link" onClick={onLogout}><Icon name="lock" />{msg("auth.signOut")}</button>
      </div>
    </header>
  );
}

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
  const shownAlerts = model?.live ? alerts : [];
  const alertCount = shownAlerts.filter(isActiveAlert).length;
  const faults = shownAlerts.some((a) => a.sev === "fault");

  function sectionContent() {
    if (!model) {
      if (error) return <FailedCard text={msg("inverter.loadFailed")} retry={reload} />;
      if (loading) return <LoadingCard height={180} />;
      return <Card><Empty>{msg("inverter.noReadings")}</Empty></Card>;
    }
    switch (section) {
      case "overview": return <OverviewTab m={model} alerts={shownAlerts} ended={ended.length} now={now} openLog={() => setSection("log")} />;
      case "phases": return <PhasesTab m={model} />;
      case "battery": return <BatteryTab m={model} health={health} />;
      case "trends": return <TrendsTab sn={model.sn} />;
      case "log": return <LogTab active={alerts} ended={ended} alarmsKnown={model.alarmsKnown} />;
    }
  }

  const observation = model && (
    <Pill icon={model.live ? "check" : "offline"} tone={model.live ? "ok" : "stale"}>
      {msg(model.live ? "inverter.online" : "inverter.offline")} · {hhmm(model.collectedAt)}
    </Pill>
  );

  return (
    <div className="layout-inverter">
      <InverterHeader section={section} select={setSection} observation={observation} alertCount={alertCount} faults={faults}
        onSettings={() => setSettingsOpen(true)} onLogout={onLogout} />
      <div key={section} className={`section-body is-${model ? section : "loading"}`}>{sectionContent()}</div>
      {section === "overview" && <PollButton onPolled={polled} />}
      {settingsOpen && <SettingsSheet measuredCap={health?.capKwh ?? null} onClose={() => setSettingsOpen(false)} onSaved={onSettings} />}
    </div>
  );
}
