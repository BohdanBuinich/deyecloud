import type { BatteryHealth } from "../../../shared/contract";
import { batteryFlow } from "../../../shared/power";
import { share } from "../../domain/format";
import type { InverterModel } from "../../domain/inverter";
import { useI18n } from "../../i18n/Locale";
import { Card } from "../../ui/Card";
import type { Loaded } from "../../ui/hooks";
import { KeyValues, Meter, Value } from "../../ui/Measure";
import { Empty, Failed, Skeleton } from "../../ui/States";

type Battery = InverterModel["battery"];
const formatReading = (value: number | null, format: Intl.NumberFormat) => value == null ? "—" : format.format(value);

function HealthRing({ soh }: { soh: number | null }) {
  const { t: msg } = useI18n();
  const radius = 34;
  const circumference = 2 * Math.PI * radius;
  return (
    <div className="soh" role="img" aria-label={soh == null ? msg("battery.unknownSoh") : `SOH ${soh}%`}>
      <svg viewBox="0 0 80 80" aria-hidden="true">
        <circle className="ring-track" cx="40" cy="40" r={radius} />
        {soh != null && soh > 0 && <circle className="ring-fill" cx="40" cy="40" r={radius}
          stroke-dasharray={`${circumference * share(soh, 100)} ${circumference}`} />}
      </svg>
      <span aria-hidden="true"><b className="num">{soh != null ? `${soh}%` : "—"}</b>SOH</span>
    </div>
  );
}

function BatteryStatus({ battery }: { battery: Battery }) {
  const { t: msg, format: { kw, k1, k0 } } = useI18n();
  const { soc, w, a, v, bmsV, tempC } = battery;
  const mode = w == null ? null : batteryFlow(w);
  const modeLabel = mode === "discharging" ? "battery.dischargePower" : mode === "charging" ? "battery.chargePower" : "common.power";
  return (
    <Card title={msg("battery.status")} aside="BMS">
      <dl className="battery-level">
        <dt>{msg("common.charge")}</dt>
        <dd>{soc == null ? "—" : <Value v={k0.format(soc)} unit="%" />}</dd>
        {soc != null && <dd><Meter value={soc} max={100} tone="ok" /></dd>}
      </dl>
      <KeyValues rows={[
        { k: msg(modeLabel), v: formatReading(w == null ? null : Math.abs(w) / 1000, kw), unit: msg("unit.kw") },
        { k: msg("common.voltage"), v: formatReading(v, k1), unit: msg("unit.v") },
        { k: msg(mode === "discharging" ? "battery.dischargeCurrent" : "common.current"), v: formatReading(a == null ? null : Math.abs(a), k1), unit: msg("unit.a") },
        { k: msg("common.temperature"), v: formatReading(tempC, k0), unit: "°C" },
        { k: msg("battery.bmsLimits"), v: bmsV ? `${k1.format(bmsV[0])}–${k1.format(bmsV[1])}` : "—", unit: msg("unit.v") },
      ]} />
    </Card>
  );
}

function BatteryWear({ result: { data: health, error, loading, reload } }: { result: Loaded<BatteryHealth | null> }) {
  const { t: msg, format: { k1, k0 } } = useI18n();
  const soh = health?.soh == null ? null : Math.round(health.soh);
  const wear = soh == null ? null : msg(soh >= 90 ? "battery.good" : soh >= 75 ? "battery.wear" : "battery.heavyWear");
  return (
    <Card title={msg("battery.wearTitle")} aside={msg("battery.window", { days: health?.days ?? 60 })}>
      {health && (health.capKwh != null || soh != null) ? (
        <>
          <div className="health">
            <HealthRing soh={soh} />
            <div className="health-text">
              <span>{msg("battery.usable")}</span>
              <span className="value num">{formatReading(health.capKwh, k1)}<small>{health.ratedKwh ? msg("battery.ratedEnergy", { energy: k1.format(health.ratedKwh) }) : msg("battery.energySuffix")}</small></span>
              {wear && <span>{wear}</span>}
            </div>
          </div>
          <KeyValues rows={[
            { k: msg("battery.cycles"), v: formatReading(health.cycles, k0) },
            { k: msg("battery.avgDischarge"), v: formatReading(health.dod.avg, k0), unit: "%" },
            { k: msg("battery.lowestCharge"), v: formatReading(health.dod.minSoc, k0), unit: "%" },
            { k: msg("battery.daysBelow"), v: k0.format(health.dod.lowDays) },
          ]} />
          <p className="foot">{msg("battery.estimation")}</p>
        </>
      ) : error ? <Failed retry={reload} /> : loading ? <Skeleton height={120} /> : <Empty>{msg("battery.noEstimate")}</Empty>}
    </Card>
  );
}

function BatteryChannels({ battery }: { battery: Battery }) {
  const { t: msg, format: { kw, k1, k0 } } = useI18n();
  const peakCurrent = Math.max(0, ...battery.channels.map(({ a }) => Math.abs(a ?? 0)));
  const title = msg("battery.channels");
  return (
    <Card title={title} aside={battery.ratedAh == null ? undefined : msg("battery.ratedCapacity", { capacity: k0.format(battery.ratedAh) })}>
      <table className="phases" aria-label={title}>
        <thead><tr>
          <th scope="col">{msg("battery.channel")}</th>
          <th scope="col">{msg("common.current")}</th>
          <th scope="col">{msg("common.power")}</th>
        </tr></thead>
        <tbody>
          {battery.channels.map(({ n, a, w }) => (
            <tr key={n}>
              <th scope="row">{msg("battery.channelPrefix")}{n}</th>
              <td className="num">
                {a == null ? "—" : msg("battery.ampValue", { value: k1.format(Math.abs(a)) })}
                {a != null && peakCurrent > 0 && <span className="phase-inline-bar" aria-hidden="true">
                  <i style={{ inlineSize: `${share(Math.abs(a), peakCurrent) * 100}%` }} />
                </span>}
              </td>
              <td className="num">{w == null ? "—" : msg("battery.powerValue", { value: kw.format(Math.abs(w) / 1000) })}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

export function BatteryTab({ model, health }: { model: InverterModel; health: Loaded<BatteryHealth | null> }) {
  const { t: msg, format: { kwh, k0 } } = useI18n();
  const { battery } = model;
  return (
    <>
      {model.live ? <BatteryStatus battery={battery} />
        : <Card title={msg("battery.status")}><Empty icon="offline">{msg("battery.stale")}</Empty></Card>}
      <BatteryWear result={health} />
      {model.live && battery.channels.length > 1 && <BatteryChannels battery={battery} />}
      {model.live && (
        <Card title={msg("battery.counters")} aside={msg("unit.kwh")}>
          <KeyValues rows={[
            { k: msg("battery.chargeToday"), v: battery.chargeToday == null ? "—" : kwh(battery.chargeToday) },
            { k: msg("battery.dischargeToday"), v: battery.dischargeToday == null ? "—" : kwh(battery.dischargeToday) },
            { k: msg("battery.chargeTotal"), v: formatReading(battery.chargeTotal, k0) },
            { k: msg("battery.dischargeTotal"), v: formatReading(battery.dischargeTotal, k0) },
          ]} />
        </Card>
      )}
    </>
  );
}
