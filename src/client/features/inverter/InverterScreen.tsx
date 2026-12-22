import { useId, useMemo, useState } from "preact/hooks";
import { getBatteryHealth, getDevice } from "../../api/endpoints";
import type { Settings } from "../../../shared/contract";
import { activeAlerts, endedAlerts, isActiveAlert } from "../../domain/alerts";
import { readInverter } from "../../domain/inverter";
import { useI18n } from "../../i18n/Locale";
import { Card } from "../../ui/Card";
import { useLoad } from "../../ui/hooks";
import { Empty, FailedCard, LoadingCard } from "../../ui/States";
import { BatteryTab } from "./BatteryTab";
import { InverterHeader, InverterNavigation, type InverterSection } from "./InverterNavigation";
import { LogTab, type LogFilter } from "./LogTab";
import { OverviewTab } from "./OverviewTab";
import { PhasesTab } from "./PhasesTab";
import { SettingsSheet } from "./SettingsSheet";
import { TrendsTab } from "./TrendsTab";

export function InverterScreen({ now, onLogout, onSettings }: {
  now: number; onLogout: () => void; onSettings: (settings: Settings) => void;
}) {
  const { t: msg, locale } = useI18n();
  const panelId = useId();
  const [section, setSection] = useState<InverterSection>("overview");
  const [logFilter, setLogFilter] = useState<LogFilter>("all");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const device = useLoad(getDevice, "device", 60_000);
  const health = useLoad(getBatteryHealth, "battery-health");
  const snapshot = device.data;
  const model = useMemo(() => snapshot ? readInverter(snapshot, now, locale) : null, [snapshot, now, locale]);
  const alerts = useMemo(() => snapshot ? activeAlerts(snapshot, locale) : [], [snapshot, locale]);
  const resolved = useMemo(() => snapshot ? endedAlerts(snapshot, locale) : [], [snapshot, locale]);
  const currentAlerts = model?.live ? alerts : [];

  function refresh() {
    void device.reload();
    void health.reload();
    setRefreshVersion((version) => version + 1);
  }

  function selectSection(next: InverterSection) {
    if (next === section) return;
    setLogFilter("all");
    setSection(next);
  }

  function openAlertLog() {
    document.getElementById(`${panelId}-log`)?.focus();
    setLogFilter("alerts");
    setSection("log");
  }

  function renderSection() {
    if (!model) {
      if (device.error) return <FailedCard text={msg("inverter.loadFailed")} retry={device.reload} />;
      if (device.loading) return <LoadingCard height={180} />;
      return <Card><Empty>{msg("inverter.noReadings")}</Empty></Card>;
    }
    switch (section) {
      case "overview": return <OverviewTab model={model} alerts={currentAlerts} resolvedCount={resolved.length} now={now} openLog={openAlertLog} />;
      case "phases": return <PhasesTab model={model} />;
      case "battery": return <BatteryTab model={model} health={health} />;
      case "trends": return <TrendsTab sn={model.sn} refreshVersion={refreshVersion} />;
      case "log": return <LogTab active={alerts} ended={resolved} alarmsKnown={model.alarmsKnown}
        initialFilter={logFilter} refreshVersion={refreshVersion} />;
    }
  }

  return (
    <div className="layout-inverter">
      <InverterHeader model={model} onRefresh={refresh} onSettings={() => setSettingsOpen(true)} onLogout={onLogout} />
      <InverterNavigation section={section} select={selectSection} panelId={panelId}
        alertCount={currentAlerts.filter(isActiveAlert).length} hasFault={currentAlerts.some((alert) => alert.sev === "fault")} />
      <section id={panelId} className="inverter-panel" aria-labelledby={`${panelId}-${section}`}>
        <div key={section} className={`section-body is-${model ? section : "loading"}`}>{renderSection()}</div>
      </section>
      {settingsOpen && <SettingsSheet measuredCap={health.data?.capKwh ?? null} onClose={() => setSettingsOpen(false)} onSaved={onSettings} />}
    </div>
  );
}
