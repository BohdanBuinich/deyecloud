/* Live readings, alerts, daily energy and detailed measurements. */
import type { ComponentChildren } from "preact";
import { batteryFlow } from "../../../shared/power";
import type { AlertItem } from "../../domain/alerts";
import { heat, type InverterModel } from "../../domain/inverter";
import { useI18n } from "../../i18n/useI18n";
import { batteryIcon, looksLow } from "../../ui/battery";
import { Card } from "../../ui/Card";
import { Icon, type IconName } from "../../ui/Icon";
import { KeyValues, Meter, Value } from "../../ui/Measure";
import { Empty } from "../../ui/States";
import { AlertsCard } from "./AlertList";

const HEAT = { ok: ["ok", "inverter.normalTemperature"], warm: ["batt", "inverter.warm"], hot: ["low", "inverter.hot"] } as const;

/** A vital sign: label, one value, a visual, one line of context. */
function Vital({ icon, label, value, visual, note }: { icon: IconName; label: string; value: ComponentChildren; visual?: ComponentChildren; note?: string }) {
  return (
    <dl className="vital">
      <dt className="vital-label"><Icon name={icon} />{label}</dt>
      <dd className="vital-value">{value}</dd>
      {visual && <dd>{visual}</dd>}
      {note && <dd className="vital-note">{note}</dd>}
    </dl>
  );
}

function Vitals({ model, offline }: { model: InverterModel; offline: boolean }) {
  const { t: msg, format: { axisN, k2, kw, k0 } } = useI18n();
  if (offline) return <Empty icon="offline">{msg("inverter.stale")}</Empty>;
  const { grid, battery, inverterTempC: temperature } = model;
  const mode = battery.w == null ? null : batteryFlow(battery.w);
  const temperatureState = temperature == null ? null : HEAT[heat(temperature)];
  const gridState = grid.on == null ? msg("inverter.noGridReading") : grid.on ? msg("inverter.gridVoltagePresent") : msg("inverter.gridUnavailable");
  return (
    <div className="vitals">
      <Vital icon={grid.on === false ? "pylonOff" : "pylon"} label={msg("common.grid")}
        value={<span className="grid-state">{gridState}</span>}
        visual={grid.on != null && <dl className="grid-voltages" aria-label={msg("inverter.voltageByPhase")}>
          {grid.phases.map(({ name, v }) => <div key={name}><dt>{name}</dt><dd className="num">{v == null ? "—" : msg("phase.voltageValue", { value: axisN.format(v) })}</dd></div>)}
        </dl>}
        note={grid.on && grid.hz != null && grid.hz > 0 ? msg("phase.frequency", { value: k2.format(grid.hz) }) : undefined} />
      <Vital icon="building" label={msg("common.load")}
        value={model.load.totalW == null ? "—" : <Value v={kw.format(model.load.totalW / 1000)} unit={msg("unit.kw")} />}
        visual={<Meter value={model.load.loadShare} max={1} tone="accent" />}
        note={model.load.loadShare != null && model.ratedW ? msg("inverter.loadShare", { share: Math.round(model.load.loadShare * 100), rated: k0.format(model.ratedW / 1000) }) : msg("inverter.unknownRating")} />
      <Vital icon={batteryIcon(battery.soc)} label={msg("common.battery")}
        value={battery.soc == null ? "—" : <Value v={Math.round(battery.soc)} unit="%" />}
        visual={<Meter value={battery.soc} max={100} tone={looksLow(battery.soc) ? "low" : "ok"} />}
        note={[mode === "discharging" ? msg("inverter.discharging", { power: kw.format(battery.w! / 1000) }) : mode === "charging" ? msg("inverter.charging", { power: kw.format(-battery.w! / 1000) }) : mode === "idle" ? msg("inverter.standby") : msg("inverter.unknownPower"), battery.tempC != null ? `${k0.format(battery.tempC)}\u00a0°C` : null].filter(Boolean).join(" · ")} />
      <Vital icon="temp" label={msg("common.inverter")}
        value={temperature == null ? "—" : <Value v={k0.format(temperature)} unit="°C" />}
        visual={<Meter value={temperature} max={80} tone={temperatureState?.[0] ?? "stale"} />}
        note={msg(temperatureState?.[1] ?? "chart.noDataLower")} />
    </div>
  );
}

export function OverviewTab({ model, offline, alerts, resolvedCount, now, openLog }: {
  model: InverterModel; offline: boolean; alerts: AlertItem[]; resolvedCount: number; now: number; openLog: () => void;
}) {
  const { t: msg, format: { kwh, measurement } } = useI18n();
  const energy = (value: number | null) => value == null ? "—" : kwh(value);
  return (
    <>
      <Card title={msg("common.now")} className="span-all"><Vitals model={model} offline={offline} /></Card>
      <AlertsCard offline={offline} alarmsKnown={model.alarmsKnown} alerts={alerts} ended={resolvedCount} now={now} openLog={openLog} />
      <Card title={msg("inverter.energyToday")} aside={msg("unit.kwh")}>
        <KeyValues rows={[
          { k: msg("common.used"), v: energy(model.load.today) },
          { k: msg("common.gridImport"), v: energy(model.grid.importToday) },
          { k: msg("inverter.batteryCharge"), v: energy(model.battery.chargeToday) },
          { k: msg("inverter.batteryDischarge"), v: energy(model.battery.dischargeToday) },
        ]} />
      </Card>
      {model.groups.length > 0 && (
        <Card className="span-all readings-card">
          <details className="all-points">
            <summary>{msg("inverter.allReadings")}<Icon name="chevR" /></summary>
            <div className="point-groups">
              {model.groups.map((group) => (
                <section key={group.id}>
                  <h3>{group.title}</h3>
                  <dl>{group.items.map((reading, index) => (
                    <div key={reading.key + index}>
                      <dt>{reading.key}</dt>
                      <dd className="num">{measurement(reading.value)}{reading.unit && <small> {reading.unit}</small>}</dd>
                    </div>
                  ))}</dl>
                </section>
              ))}
            </div>
          </details>
        </Card>
      )}
    </>
  );
}
