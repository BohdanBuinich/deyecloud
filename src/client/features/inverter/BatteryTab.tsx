import { useI18n } from "../../i18n/Locale";
/* Інвертор → Батарея: BMS readings, DC channels, measured health, energy counters. */
import type { BatteryHealth } from "../../api/endpoints";
import { battMode, type InverterModel } from "../../domain/inverter";
import { share } from "../../domain/format";
import { Card } from "../../ui/Card";
import { KeyValues } from "../../ui/Measure";
import { Empty } from "../../ui/States";

function HealthRing({ soh }: { soh: number | null }) {
  const { t: msg } = useI18n();
  const R = 34, C = 2 * Math.PI * R;
  return (
    <div className="soh" role="img" aria-label={soh == null ? msg("battery.unknownSoh") : `SOH ${soh}%`}>
      <svg viewBox="0 0 80 80" aria-hidden="true">
        <circle className="ring-track" cx="40" cy="40" r={R} />
        {soh != null && <circle className="ring-fill" cx="40" cy="40" r={R} stroke-dasharray={`${(C * Math.min(100, soh)) / 100} ${C}`} />}
      </svg>
      <span aria-hidden="true"><b className="num">{soh != null ? `${soh}%` : "—"}</b>SOH</span>
    </div>
  );
}

export function BatteryTab({ m, health: h }: { m: InverterModel; health: BatteryHealth | null }) {
  const { t: msg, format: { kw, k1, k0 } } = useI18n();
  const num = (v: number | null, format = k0.format) => v == null ? "—" : format(v);
  if (!m.live) return <Card><Empty icon="offline">{msg("battery.stale")}</Empty></Card>;
  const b = m.battery, mode = battMode(b.w), out = mode === "discharge";
  const soh = h?.soh != null ? Math.round(h.soh) : null;
  const wear = soh == null ? null : soh >= 90 ? msg("battery.good") : soh >= 75 ? msg("battery.wear") : msg("battery.heavyWear");
  const maxA = Math.max(...b.channels.map((c) => Math.abs(c.a ?? 0)));

  return (
    <>
      <Card title={msg("battery.status")} aside="BMS">
        <KeyValues rows={[
          { k: msg("common.charge"), v: num(b.soc), unit: "%" },
          { k: out ? msg("battery.dischargePower") : mode === "charge" ? msg("battery.chargePower") : msg("common.power"), v: num(b.w == null ? null : Math.abs(b.w) / 1000, kw.format), unit: msg("unit.kw") },
          { k: msg("common.voltage"), v: num(b.v, k1.format), unit: msg("unit.v") },
          { k: out ? msg("battery.dischargeCurrent") : msg("common.current"), v: num(b.a == null ? null : Math.abs(b.a), k1.format), unit: msg("unit.a") },
          { k: msg("common.temperature"), v: num(b.tempC), unit: "°C" },
          { k: msg("battery.bmsLimits"), v: b.bmsV ? `${k1.format(b.bmsV[0])}–${k1.format(b.bmsV[1])}` : "—", unit: msg("unit.v") },
        ]} />
      </Card>

      <Card title={msg("battery.wearTitle")} aside={msg("battery.window", { days: h?.days ?? 60 })}>
        {h && (h.capKwh != null || soh != null) ? (
          <>
            <div className="health">
              <HealthRing soh={soh} />
              <p className="health-text">
                <span className="value num">{num(h.capKwh, k1.format)}<small>{h.ratedKwh ? msg("battery.ratedEnergy", { energy: k1.format(h.ratedKwh) }) : msg("battery.energySuffix")}</small></span>
                <span>{msg("battery.usable")}{wear ? ` · ${wear}` : ""}</span>
              </p>
            </div>
            <KeyValues rows={[
              { k: msg("battery.cycles"), v: num(h.cycles) },
              { k: msg("battery.avgDischarge"), v: num(h.dod.avg), unit: "%" },
              { k: msg("battery.lowestCharge"), v: num(h.dod.minSoc), unit: "%" },
              { k: msg("battery.daysBelow"), v: k0.format(h.dod.lowDays) },
            ]} />
            <p className="foot">{msg("battery.estimation")}</p>
          </>
        ) : <Empty>{msg("battery.noEstimate")}</Empty>}
      </Card>

      {b.channels.length > 1 && (
        <Card title={msg("battery.channels")} aside={b.ratedAh != null ? msg("battery.ratedCapacity", { capacity: k0.format(b.ratedAh) }) : undefined}>
          <table className="phases">
            <thead><tr><th scope="col"><span className="sr">{msg("battery.channel")}</span></th><th scope="col">{msg("common.current")}</th><th scope="col">{msg("common.power")}</th></tr></thead>
            <tbody>
              {b.channels.map((c) => (
                <tr key={c.n}>
                  <th scope="row">{msg("battery.channelPrefix")}{c.n}</th>
                  <td className="num">{c.a == null ? "—" : msg("battery.ampValue", { value: k1.format(Math.abs(c.a)) })}</td>
                  <td className="num">{c.w == null ? "—" : msg("battery.powerValue", { value: kw.format(Math.abs(c.w) / 1000) })}</td>
                  <td className="phase-bar" aria-hidden="true"><i style={{ inlineSize: `${share(Math.abs(c.a ?? 0), maxA) * 100}%` }} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      <Card title={msg("battery.counters")} aside={msg("unit.kwh")}>
        <KeyValues rows={[
          { k: msg("battery.chargeToday"), v: num(b.chargeToday, k1.format) },
          { k: msg("battery.dischargeToday"), v: num(b.dischargeToday, k1.format) },
          { k: msg("battery.chargeTotal"), v: num(b.chargeTotal) },
          { k: msg("battery.dischargeTotal"), v: num(b.dischargeTotal) },
        ]} />
      </Card>
    </>
  );
}
