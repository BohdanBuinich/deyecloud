import { useId, useMemo, useState } from "preact/hooks";
import { MINUTE_MS } from "../../../shared/durations";
import { getBatteryHealth, getDevice } from "../../api/endpoints";
import { activeAlerts, endedAlerts, isActiveAlert } from "../../domain/alerts";
import { readInverter, reporting } from "../../domain/inverter";
import { useI18n } from "../../i18n/useI18n";
import { Card } from "../../ui/Card";
import { useLoad } from "../../hooks/useLoad";
import { Empty, FailedCard } from "../../ui/States";
import { RowsPlaceholder } from "../../ui/Placeholder";
import { BatteryTab } from "./BatteryTab";
import { InverterHeader } from "./InverterHeader";
import { InverterNavigation, type InverterSection } from "./InverterNavigation";
import { LogTab, type LogFilter } from "./LogTab";
import { OverviewTab } from "./OverviewTab";
import { PhasesTab } from "./PhasesTab";
import { SettingsSheet } from "./SettingsSheet";
import { TrendsTab } from "./TrendsTab";

export function InverterScreen({ now }: { now: number }) {
  const { t: msg, locale } = useI18n();
  const panelId = useId();
  const [section, setSection] = useState<InverterSection>("overview");
  const [logFilter, setLogFilter] = useState<LogFilter>("all");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const device = useLoad("device", getDevice, { everyMs: MINUTE_MS });
  const health = useLoad("battery-health", getBatteryHealth);
  const snapshot = device.data;
  const model = useMemo(() => (snapshot ? readInverter(snapshot, locale) : null), [snapshot, locale]);
  const state = snapshot ? reporting(snapshot, now, device) : "offline";
  const offline = state === "offline",
    waiting = snapshot === undefined && !device.failed;
  const alerts = useMemo(() => (snapshot ? activeAlerts(snapshot, locale) : []), [snapshot, locale]);
  const resolved = useMemo(() => (snapshot ? endedAlerts(snapshot, locale) : []), [snapshot, locale]);
  const currentAlerts = offline ? [] : alerts;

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
      if (waiting)
        return (
          <Card>
            <RowsPlaceholder />
          </Card>
        );
      if (device.failed) return <FailedCard text={msg("inverter.loadFailed")} retry={device.reload} />;
      return (
        <Card>
          <Empty>{msg("inverter.noReadings")}</Empty>
        </Card>
      );
    }
    switch (section) {
      case "overview":
        return (
          <OverviewTab
            model={model}
            offline={offline}
            alerts={currentAlerts}
            resolvedCount={resolved.length}
            now={now}
            openLog={openAlertLog}
          />
        );
      case "phases":
        return <PhasesTab model={model} offline={offline} />;
      case "battery":
        return <BatteryTab model={model} offline={offline} health={health} />;
      case "trends":
        return <TrendsTab sn={model.sn} now={now} />;
      case "log":
        return (
          <LogTab
            now={now}
            active={alerts}
            ended={resolved}
            alarmsKnown={model.alarmsKnown}
            initialFilter={logFilter}
          />
        );
    }
  }

  return (
    <div className="layout-inverter">
      <InverterHeader
        model={model}
        state={state}
        waiting={waiting}
        now={now}
        onSettings={() => setSettingsOpen(true)}
      />
      <InverterNavigation
        section={section}
        select={selectSection}
        panelId={panelId}
        alertCount={currentAlerts.filter(isActiveAlert).length}
        hasFault={currentAlerts.some((alert) => alert.sev === "fault")}
      />
      <section id={panelId} className="inverter-panel" aria-labelledby={`${panelId}-${section}`}>
        <div
          key={section}
          className={`section-body is-${model ? section : "loading"}`}
          data-outgoing={state === "checking"}
        >
          {renderSection()}
        </div>
      </section>
      {settingsOpen && (
        <SettingsSheet measuredCap={health.data?.capKwh ?? null} onClose={() => setSettingsOpen(false)} />
      )}
    </div>
  );
}
