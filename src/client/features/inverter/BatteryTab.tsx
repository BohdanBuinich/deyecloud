import { WEAR_DAYS, type BatteryHealth } from "../../../shared/contract";
import { batteryFlow } from "../../../shared/power";
import { CELSIUS, NO_VALUE, share, valueText, withUnit } from "../../domain/format";
import type { InverterModel } from "../../domain/inverter";
import { useI18n } from "../../i18n/useI18n";
import { Card } from "../../ui/Card";
import type { Loaded } from "../../hooks/useLoad";
import { KeyValues, Meter, Value } from "../../ui/Measure";
import { Ring } from "../../ui/Ring";
import { RowsPlaceholder } from "../../ui/Placeholder";
import { Empty, Failed } from "../../ui/States";

type Battery = InverterModel["battery"];

function HealthRing({ soh }: { soh: number | null }) {
  const { t: msg } = useI18n();
  return (
    <div className="soh" role="img" aria-label={soh == null ? msg("battery.unknownSoh") : `SOH ${soh}%`}>
      <Ring percent={soh} size={80} radius={34} />
      <span aria-hidden="true">
        <b className="num">{valueText(soh, (percent) => `${percent}%`)}</b>SOH
      </span>
    </div>
  );
}

function BatteryStatus({ battery }: { battery: Battery }) {
  const {
    t: msg,
    format: { kw, k1, k0 },
  } = useI18n();
  const { soc, w, a, v, bmsV, tempC } = battery;
  const mode = w == null ? null : batteryFlow(w);
  const modeLabel =
    mode === "discharging" ? "battery.dischargePower" : mode === "charging" ? "battery.chargePower" : "common.power";
  return (
    <Card title={msg("battery.status")} aside="BMS">
      <dl className="battery-level">
        <dt>{msg("common.charge")}</dt>
        <dd>{soc == null ? NO_VALUE : <Value v={k0.format(soc)} unit="%" />}</dd>
        {soc != null && (
          <dd>
            <Meter value={soc} max={100} tone="ok" />
          </dd>
        )}
      </dl>
      <KeyValues
        rows={[
          { k: msg(modeLabel), v: valueText(w, (watts) => kw(Math.abs(watts))), unit: msg("unit.kw") },
          { k: msg("common.voltage"), v: valueText(v, k1), unit: msg("unit.v") },
          {
            k: msg(mode === "discharging" ? "battery.dischargeCurrent" : "common.current"),
            v: valueText(a, (amps) => k1.format(Math.abs(amps))),
            unit: msg("unit.a"),
          },
          { k: msg("common.temperature"), v: valueText(tempC, k0), unit: CELSIUS },
          {
            k: msg("battery.bmsLimits"),
            v: bmsV ? `${k1.format(bmsV[0])}–${k1.format(bmsV[1])}` : NO_VALUE,
            unit: msg("unit.v"),
          },
        ]}
      />
    </Card>
  );
}

function BatteryWear({ result: { data: health, failed, reload } }: { result: Loaded<BatteryHealth | null> }) {
  const {
    t: msg,
    format: { k1, k0 },
  } = useI18n();
  const soh = health?.soh == null ? null : Math.round(health.soh);
  const wear = soh == null ? null : msg(soh >= 90 ? "battery.good" : soh >= 75 ? "battery.wear" : "battery.heavyWear");
  return (
    <Card title={msg("battery.wearTitle")} aside={msg("battery.window", { days: health?.days ?? WEAR_DAYS })}>
      {health && (health.capKwh != null || soh != null) ? (
        <>
          <div className="health">
            <HealthRing soh={soh} />
            <div className="health-text">
              <span>{msg("battery.usable")}</span>
              <span className="value num">
                {valueText(health.capKwh, k1)}
                <small>
                  {health.ratedKwh
                    ? msg("battery.ratedEnergy", { energy: k1.format(health.ratedKwh) })
                    : msg("battery.energySuffix")}
                </small>
              </span>
              {wear && <span>{wear}</span>}
            </div>
          </div>
          <KeyValues
            rows={[
              { k: msg("battery.cycles"), v: valueText(health.cycles, k0) },
              { k: msg("battery.avgDischarge"), v: valueText(health.dod.avg, k0), unit: "%" },
              { k: msg("battery.lowestCharge"), v: valueText(health.dod.minSoc, k0), unit: "%" },
              { k: msg("battery.daysBelow"), v: k0.format(health.dod.lowDays) },
            ]}
          />
          <p className="foot">{msg("battery.estimation")}</p>
        </>
      ) : failed ? (
        <Failed retry={reload} />
      ) : health === undefined ? (
        <RowsPlaceholder />
      ) : (
        <Empty>{msg("battery.noEstimate")}</Empty>
      )}
    </Card>
  );
}

function BatteryChannels({ battery }: { battery: Battery }) {
  const {
    t: msg,
    format: { kwText, k1, k0 },
  } = useI18n();
  const peakCurrent = Math.max(0, ...battery.channels.map(({ a }) => Math.abs(a ?? 0)));
  const title = msg("battery.channels");
  return (
    <Card
      title={title}
      aside={
        battery.ratedAh == null ? undefined : msg("battery.ratedCapacity", { capacity: k0.format(battery.ratedAh) })
      }
    >
      <table className="phases" aria-label={title}>
        <thead>
          <tr>
            <th scope="col">{msg("battery.channel")}</th>
            <th scope="col">{msg("common.current")}</th>
            <th scope="col">{msg("common.power")}</th>
          </tr>
        </thead>
        <tbody>
          {battery.channels.map(({ n, a, w }) => (
            <tr key={n}>
              <th scope="row">
                {msg("battery.channelPrefix")}
                {n}
              </th>
              <td className="num">
                {valueText(a, (amps) => withUnit(k1.format(Math.abs(amps)), msg("unit.a")))}
                {a != null && peakCurrent > 0 && (
                  <span className="phase-inline-bar" aria-hidden="true">
                    <i style={{ inlineSize: `${share(Math.abs(a), peakCurrent) * 100}%` }} />
                  </span>
                )}
              </td>
              <td className="num">{valueText(w, (watts) => kwText(Math.abs(watts)))}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

export function BatteryTab({
  model,
  offline,
  health,
}: {
  model: InverterModel;
  offline: boolean;
  health: Loaded<BatteryHealth | null>;
}) {
  const {
    t: msg,
    format: { kwh, k0 },
  } = useI18n();
  const { battery } = model;
  return (
    <>
      {offline ? (
        <Card title={msg("battery.status")}>
          <Empty icon="offline">{msg("battery.stale")}</Empty>
        </Card>
      ) : (
        <BatteryStatus battery={battery} />
      )}
      <BatteryWear result={health} />
      {!offline && battery.channels.length > 1 && <BatteryChannels battery={battery} />}
      {!offline && (
        <Card title={msg("battery.counters")} aside={msg("unit.kwh")}>
          <KeyValues
            rows={[
              { k: msg("battery.chargeToday"), v: valueText(battery.chargeToday, kwh) },
              {
                k: msg("battery.dischargeToday"),
                v: valueText(battery.dischargeToday, kwh),
              },
              { k: msg("battery.chargeTotal"), v: valueText(battery.chargeTotal, k0) },
              { k: msg("battery.dischargeTotal"), v: valueText(battery.dischargeTotal, k0) },
            ]}
          />
        </Card>
      )}
    </>
  );
}
