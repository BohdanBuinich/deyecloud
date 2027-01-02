import { useId, useMemo, useState } from "preact/hooks";
import { MINUTE_MS } from "../../../shared/durations";
import { getBatteryHealth, getDevice } from "../../api/endpoints";
import type { InverterPlace } from "../../app/route";
import { activeAlerts, endedAlerts, hasFault, isActiveAlert } from "../../domain/alerts";
import { readInverter, reporting } from "../../domain/inverter";
import { useLoad } from "../../hooks/useLoad";
import { useI18n } from "../../i18n/useI18n";
import { Card } from "../../ui/Card";
import { RowsPlaceholder } from "../../ui/Placeholder";
import { Empty, FailedCard } from "../../ui/States";
import { BatteryTab } from "./BatteryTab";
import { InverterHeader } from "./InverterHeader";
import { InverterNavigation } from "./InverterNavigation";
import { LogTab } from "./LogTab";
import { OverviewTab } from "./OverviewTab";
import { PhasesTab } from "./PhasesTab";
import { SettingsSheet } from "./SettingsSheet";
import { TrendsTab } from "./TrendsTab";

export function InverterScreen({ now, place }: { now: number; place: InverterPlace }) {
  const { section } = place;
  const { t: msg, locale } = useI18n();
  const panelId = useId();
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

  /** The link to the log leaves with its section: the focus goes on from the log's own tab. */
  const focusLogTab = () => document.getElementById(`${panelId}-log`)?.focus();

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
    switch (place.section) {
      case "overview":
        return (
          <OverviewTab
            model={model}
            offline={offline}
            alerts={currentAlerts}
            resolvedCount={resolved.length}
            now={now}
            onOpenLog={focusLogTab}
          />
        );
      case "phases":
        return <PhasesTab model={model} offline={offline} />;
      case "battery":
        return <BatteryTab model={model} offline={offline} health={health} />;
      case "trends":
        return <TrendsTab sn={model.sn} now={now} metric={place.metric} days={place.days} phases={place.phases} />;
      case "log":
        return (
          <LogTab now={now} active={alerts} ended={resolved} alarmsKnown={model.alarmsKnown} filter={place.filter} />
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
        panelId={panelId}
        alertCount={currentAlerts.filter(isActiveAlert).length}
        fault={hasFault(currentAlerts)}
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
