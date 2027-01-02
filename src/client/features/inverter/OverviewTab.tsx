/* Live readings, alerts, daily energy and detailed measurements. */
import type { ComponentChildren } from "preact";
import { batteryFlow } from "../../../shared/power";
import type { AlertItem } from "../../domain/alerts";
import { CELSIUS, NO_VALUE, valueText, withUnit } from "../../domain/format";
import { heat, HEAT_C, type InverterModel } from "../../domain/inverter";
import { useI18n } from "../../i18n/useI18n";
import { batteryIcon, looksLow } from "../../ui/battery";
import { Card } from "../../ui/Card";
import { Icon, type IconName } from "../../ui/Icon";
import { KeyValues, Meter, Value } from "../../ui/Measure";
import { Empty } from "../../ui/States";
import { AlertsCard } from "./AlertList";

const HEAT = {
  ok: ["ok", "inverter.normalTemperature"],
  warm: ["batt", "inverter.warm"],
  hot: ["low", "inverter.hot"],
} as const;

/** A wide reading spans the two-column layout on narrow screens. */
function Vital({
  icon,
  label,
  aside,
  value,
  note,
  visual,
  wide,
}: {
  icon: IconName;
  label: string;
  aside?: string;
  value: ComponentChildren;
  note?: string;
  visual?: ComponentChildren;
  wide?: boolean;
}) {
  return (
    <dl className={`vital${wide ? " is-wide" : ""}`}>
      <dt className="icon-label vital-label">
        <Icon name={icon} />
        {label}
      </dt>
      {aside && <dd className="vital-aside">{aside}</dd>}
      <dd className="vital-value">{value}</dd>
      {note && <dd className="vital-note">{note}</dd>}
      {visual && <dd>{visual}</dd>}
    </dl>
  );
}

function Vitals({ model, offline }: { model: InverterModel; offline: boolean }) {
  const {
    t: msg,
    format: { axisN, k2, kw, k0 },
  } = useI18n();
  if (offline) return <Empty icon="offline">{msg("inverter.stale")}</Empty>;
  const { grid, load, battery, ratedW, inverterTempC: temperature } = model;
  const temperatureState = temperature == null ? null : HEAT[heat(temperature)];
  const gridState = msg(
    grid.on == null ? "inverter.noGridReading" : grid.on ? "inverter.gridVoltagePresent" : "inverter.gridUnavailable",
  );
  const frequency = grid.hz == null ? null : msg("inverter.hertz", { value: k2.format(grid.hz) });
  const gridAside = frequency ? `${gridState} · ${frequency}` : gridState;
  const loadNote =
    load.loadShare != null && ratedW
      ? msg("inverter.loadShare", { share: Math.round(load.loadShare * 100), rated: k0.format(ratedW / 1000) })
      : msg("inverter.unknownRating");
  const batteryNote = () => {
    if (battery.w == null) return msg("inverter.unknownPower");
    const flow = batteryFlow(battery.w);
    if (flow === "idle") return msg("inverter.standby");
    return msg(`inverter.${flow}`, { power: kw(Math.abs(battery.w)) });
  };

  return (
    <div className="vitals">
      <Vital
        wide
        icon={grid.on === false ? "pylonOff" : "pylon"}
        label={msg("common.grid")}
        aside={gridAside}
        value={
          <ul className="grid-voltages" aria-label={msg("inverter.voltageByPhase")}>
            {grid.phases.map(({ name, v }) => (
              <li key={name} data-phase={name}>
                <span className="phase-label">{name}</span>{" "}
                {v == null ? <span>{NO_VALUE}</span> : <Value v={axisN.format(v)} unit={msg("unit.v")} />}
              </li>
            ))}
          </ul>
        }
      />
      <Vital
        wide
        icon="building"
        label={msg("common.load")}
        value={load.totalW == null ? NO_VALUE : <Value v={kw(load.totalW)} unit={msg("unit.kw")} />}
        note={loadNote}
        visual={<Meter value={load.loadShare} max={1} tone="accent" />}
      />
      <Vital
        icon={batteryIcon(battery.soc)}
        label={msg("common.battery")}
        aside={battery.tempC == null ? undefined : withUnit(k0.format(battery.tempC), CELSIUS)}
        value={battery.soc == null ? NO_VALUE : <Value v={Math.round(battery.soc)} unit="%" />}
        note={batteryNote()}
        visual={<Meter value={battery.soc} max={100} tone={looksLow(battery.soc) ? "low" : "ok"} />}
      />
      <Vital
        icon="temp"
        label={msg("common.inverter")}
        value={temperature == null ? NO_VALUE : <Value v={k0.format(temperature)} unit={CELSIUS} />}
        note={msg(temperatureState?.[1] ?? "chart.noDataLower", { limit: HEAT_C.warm })}
        visual={<Meter value={temperature} max={80} tone={temperatureState?.[0] ?? "stale"} />}
      />
    </div>
  );
}

export function OverviewTab({
  model,
  offline,
  alerts,
  resolvedCount,
  now,
  onOpenLog,
}: {
  model: InverterModel;
  offline: boolean;
  alerts: AlertItem[];
  resolvedCount: number;
  now: number;
  onOpenLog: () => void;
}) {
  const {
    t: msg,
    format: { kwh, measurement },
  } = useI18n();
  const energy = (value: number | null) => valueText(value, kwh);
  return (
    <>
      <Card title={msg("common.now")} className="span-all">
        <Vitals model={model} offline={offline} />
      </Card>
      <AlertsCard
        offline={offline}
        alarmsKnown={model.alarmsKnown}
        alerts={alerts}
        ended={resolvedCount}
        now={now}
        onOpenLog={onOpenLog}
      />
      <Card title={msg("inverter.energyToday")} aside={msg("unit.kwh")}>
        <KeyValues
          rows={[
            { k: msg("common.used"), v: energy(model.load.today) },
            { k: msg("common.gridImport"), v: energy(model.grid.importToday) },
            { k: msg("inverter.batteryCharge"), v: energy(model.battery.chargeToday) },
            { k: msg("inverter.batteryDischarge"), v: energy(model.battery.dischargeToday) },
          ]}
        />
      </Card>
      {model.groups.length > 0 && (
        <Card className="span-all readings-card">
          <details className="all-points">
            <summary>
              {msg("inverter.allReadings")}
              <Icon name="chevR" />
            </summary>
            <div className="point-groups">
              {model.groups.map((group) => (
                <section key={group.id}>
                  <h3>{group.title}</h3>
                  <dl>
                    {group.items.map((reading, index) => (
                      <div key={reading.key + index}>
                        <dt>{reading.key}</dt>
                        <dd className="num">
                          {measurement(reading.value)}
                          {reading.unit && <small> {reading.unit}</small>}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </section>
              ))}
            </div>
          </details>
        </Card>
      )}
    </>
  );
}
