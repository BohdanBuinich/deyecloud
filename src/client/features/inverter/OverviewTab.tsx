import { useI18n } from "../../i18n/Locale";
/* Інвертор → Огляд: alerts, four vitals, today's energy, the device and every
   measure point, and "poll now". */
import type { ComponentChildren } from "preact";
import type { AlertItem } from "../../domain/alerts";
import { battMode, heat, type InverterModel } from "../../domain/inverter";
import { hhmm } from "../../domain/format";
import { Card } from "../../ui/Card";
import { Icon, type IconName } from "../../ui/Icon";
import { KeyValues, Meter, Value } from "../../ui/Measure";
import { AlertsCard } from "./AlertList";

const HEAT = { ok: ["ok", "inverter.normalTemperature"], warm: ["batt", "inverter.warm"], hot: ["low", "inverter.hot"] } as const;

/** A vital sign: label, one value, a visual, one line of context. */
function Vital({ icon, label, value, visual, note }: { icon: IconName; label: string; value: ComponentChildren; visual?: ComponentChildren; note?: string }) {
  return (
    <div className="vital">
      <p className="vital-label"><Icon name={icon} />{label}</p>
      <p className="vital-value">{value}</p>
      {visual}
      {note && <p className="vital-note">{note}</p>}
    </div>
  );
}

function Vitals({ m }: { m: InverterModel }) {
  const { t: msg, format: { axisN, k2, kw, k0 } } = useI18n();
  if (!m.live) return <p className="vital-note">{msg("inverter.stale")}</p>;
  const g = m.grid, b = m.battery, mode = battMode(b.w), t = m.inverterTempC;
  const gridState = g.on == null ? msg("inverter.noGridReading") : g.on ? msg("inverter.gridVoltagePresent") : msg("inverter.gridUnavailable");
  return (
    <div className="vitals">
      <Vital icon={g.on === false ? "pylonOff" : "pylon"} label={msg("common.grid")}
        value={<span className="grid-state">{gridState}</span>}
        visual={g.on != null && <dl className="grid-voltages" aria-label={msg("inverter.voltageByPhase")}>
          {g.phases.map(({ name, v }) => <div key={name}><dt>{name}</dt><dd className="num">{v == null ? "—" : msg("phase.voltageValue", { value: axisN.format(v) })}</dd></div>)}
        </dl>}
        note={g.on && g.hz != null && g.hz > 0 ? msg("phase.frequency", { value: k2.format(g.hz) }) : undefined} />
      <Vital icon="building" label={msg("common.load")}
        value={m.load.totalW == null ? "—" : <Value v={kw.format(m.load.totalW / 1000)} unit={msg("unit.kw")} />}
        visual={<Meter value={m.load.loadShare} max={1} tone="accent" />}
        note={m.load.loadShare != null && m.ratedW ? msg("inverter.loadShare", { share: Math.round(m.load.loadShare * 100), rated: k0.format(m.ratedW / 1000) }) : msg("inverter.unknownRating")} />
      <Vital icon={b.soc != null && b.soc < 25 ? "batteryLow" : "battery"} label={msg("common.battery")}
        value={b.soc == null ? "—" : <Value v={Math.round(b.soc)} unit="%" />}
        visual={<Meter value={b.soc} max={100} tone={b.soc != null && b.soc < 25 ? "low" : "ok"} />}
        note={[mode === "discharge" ? msg("inverter.discharging", { power: kw.format(b.w! / 1000) }) : mode === "charge" ? msg("inverter.charging", { power: kw.format(-b.w! / 1000) }) : mode === "idle" ? msg("inverter.standby") : msg("inverter.unknownPower"), b.tempC != null ? `${k0.format(b.tempC)}\u00a0°C` : null].filter(Boolean).join(" · ")} />
      <Vital icon="temp" label={msg("common.inverter")}
        value={t == null ? "—" : <Value v={k0.format(t)} unit="°C" />}
        visual={<Meter value={t} max={80} tone={t == null ? "stale" : HEAT[heat(t)][0]} />}
        note={t == null ? msg("chart.noDataLower") : msg(HEAT[heat(t)][1])} />
    </div>
  );
}

export function OverviewTab({ m, alerts, ended, now, openLog }: { m: InverterModel; alerts: AlertItem[]; ended: number; now: number; openLog: () => void }) {
  const { t: msg, format: { k1, k0, measurement } } = useI18n();
  const num = (v: number | null) => v == null ? "—" : k1.format(v);
  return (
    <>
      <AlertsCard live={m.live} alarmsKnown={m.alarmsKnown} alerts={alerts} ended={ended} now={now} openLog={openLog} />
      <Card title={msg("common.now")} aside={msg("common.atTime", { time: hhmm(m.collectedAt) })} className="overview-now"><Vitals m={m} /></Card>
      <Card title={msg("inverter.energyToday")} aside={msg("unit.kwh")} className="overview-energy">
        <KeyValues rows={[
          { k: msg("common.used"), v: num(m.load.today) },
          { k: msg("common.gridImport"), v: num(m.grid.importToday) },
          { k: msg("inverter.batteryCharge"), v: num(m.battery.chargeToday) },
          { k: msg("inverter.batteryDischarge"), v: num(m.battery.dischargeToday) },
        ]} />
      </Card>
      <Card className="overview-device">
        <div className="device">
          <span className="device-icon"><Icon name="inverter" /></span>
          <div><b>{m.model}</b><span>{[m.ratedW ? msg("inverter.ratedPower", { power: k0.format(m.ratedW / 1000) }) : null, `SN ${m.sn}`].filter(Boolean).join(" · ")}</span></div>
        </div>
        <details className="all-points">
          <summary>{msg("inverter.allReadings")}<Icon name="chevR" /></summary>
          <div className="point-groups">
            {m.groups.map((g) => (
              <section key={g.id}>
                <h4>{g.title}</h4>
                <dl>{g.items.map((d, i) => <div key={d.key + i}><dt>{d.key}</dt><dd className="num">{measurement(d.value)}{d.unit ? <small> {d.unit}</small> : null}</dd></div>)}</dl>
              </section>
            ))}
          </div>
        </details>
      </Card>
    </>
  );
}
