import { useI18n } from "../../i18n/Locale";
/* A day in two tiles (time without mains, energy used) and the list of its outages.
   Shared by "Зараз" (today) and "Історія" (any day). */
import { outageMinutes, type DayModel } from "../../../shared/power";
import type { DayTotals } from "../../api/endpoints";
import { hhmm } from "../../domain/format";
import { Card } from "../../ui/Card";
import { Icon } from "../../ui/Icon";
import { Delta, Duration, KeyValues, SplitBar, Tile, Timeline, Value } from "../../ui/Measure";
import { Empty } from "../../ui/States";

export function DayTiles({ m, from, to, now }: { m: DayModel; from: number; to: number; now: number }) {
  const { t: msg, format: { k1 } } = useI18n();
  const n = m.outages.length, ongoing = m.outages.some((o) => o.ongoing);
  const known = outageMinutes(m.spans, from, Math.min(to, now)).known;
  const hasSamples = m.spans.length > 0;
  const total = m.grid + m.batt, battShare = total ? m.batt / total : 0;
  return (
    <div className="tiles">
      <Tile icon="pylonOff" tone="batt" title={msg("common.withoutPower")}
        value={known || n ? <Duration min={m.outMin} /> : "—"}
        bar={(known > 0 || n > 0) && <Timeline from={from} to={to} marks={m.outages} now={now} />}
        caption={n ? `${msg("day.outageCount", { count: n })}${ongoing ? msg("day.ongoing") : ""}` : known ? msg("day.noOutages") : msg("day.noGrid")} />
      <Tile icon="building" tone="ok" title={msg("common.used")}
        value={hasSamples ? <Value v={k1.format(total)} unit={msg("unit.kwh")} /> : "—"}
        bar={known > 0 && <SplitBar grid={m.grid} batt={m.batt} />}
        caption={!hasSamples ? msg("day.noReadings") : !known ? msg("day.unknownSource") : battShare >= 0.005 ? msg("common.batteryShare", { energy: k1.format(m.batt), share: Math.round(battShare * 100) }) : msg("day.noBatteryUse")} />
    </div>
  );
}

export function DailyEnergyTotals({ totals }: { totals: DayTotals }) {
  const { t: msg, format: { k1 } } = useI18n();
  return <>
    <KeyValues rows={[
      { k: msg("common.used"), v: totals.use == null ? "—" : k1.format(totals.use), unit: msg("unit.kwh") },
      { k: msg("common.gridImport"), v: totals.buy == null ? "—" : k1.format(totals.buy), unit: msg("unit.kwh") },
    ]} />
    <p className="foot">{msg("day.noHourly")}</p>
  </>;
}

export function OutageList({ m, from, to, now }: { m: DayModel; from: number; to: number; now: number }) {
  const { t: msg, format: { k1, dur } } = useI18n();
  if (!m.outages.length) {
    const known = outageMinutes(m.spans, from, Math.min(to, now)).known;
    return <Card title={msg("common.outages")}><Empty icon={known ? "check" : undefined}>{known ? msg("common.noObservedOutages") : msg("day.noOutageData")}</Empty></Card>;
  }
  return (
    <Card title={msg("common.outages")} aside={msg("day.outagesToday", { count: m.outages.length })}>
      <ul className="outages">
        {m.outages.slice().reverse().map((o) => (
          <li key={o.from} className={o.ongoing ? "is-live" : undefined}>
            <div className="outage-head">
              <span className="num">{hhmm(o.from)} – {o.ongoing ? msg("common.nowLower") : o.to >= to ? "24:00" : hhmm(o.to)}</span>
              <Duration min={o.min} />
            </div>
            <Timeline from={from} to={to} marks={[o]} now={now} />
            <p className="outage-meta">
              {o.ongoing && <span className="live-chip"><span className="pulse" />{msg("common.ongoing")}</span>}
              {o.socB != null && <span><Icon name="battery" />{msg("day.chargePrefix")}<b className="num">{Math.round(o.socB)}%</b><Delta n={Math.round(o.socB) - Math.round(o.socA ?? o.socB)} /></span>}
              <span><Icon name="building" />{msg("day.batteryPrefix")}<b className="num">{k1.format(o.batt)}{"\u00a0"}{msg("unit.kwh")}</b></span>
            </p>
            <p className="sr">{msg("day.withoutPowerPrefix")}{dur(o.min)}.</p>
          </li>
        ))}
      </ul>
    </Card>
  );
}
