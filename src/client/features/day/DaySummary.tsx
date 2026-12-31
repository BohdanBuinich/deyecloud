/* A day in two tiles (time without mains, energy used) and the list of its outages.
   Shared by Now (today) and History (any day). */
import type { DayTotals } from "../../../shared/contract";
import type { DayModel } from "../../domain/day";
import { batteryShare, NO_ENERGY, used } from "../../domain/energy";
import { hhmm } from "../../domain/format";
import { useI18n } from "../../i18n/useI18n";
import { Card } from "../../ui/Card";
import { Delta, Duration, KeyValues, Pill, SplitBar, Tile, Timeline, Value } from "../../ui/Measure";
import { Empty } from "../../ui/States";

export function DayTiles({ day, now }: { day: DayModel; now: number }) {
  const {
    t: msg,
    format: { kwh },
  } = useI18n();
  const { from, to, outages, energy, knownMinutes: known } = day;
  const count = outages.length,
    ongoing = outages.some((o) => o.ongoing);
  const hasGridHistory = known > 0 || count > 0;
  const hasSpans = day.spans.length > 0;
  const battShare = batteryShare(energy);
  const outageCaption = count
    ? msg("day.outageCount", { count }) + (ongoing ? msg("day.ongoing") : "")
    : msg(known ? "day.noOutages" : "day.noGrid");
  const energyCaption = !hasSpans
    ? msg("day.noReadings")
    : !known
      ? msg("day.unknownSource")
      : battShare >= 0.005
        ? msg("common.batteryShare", { energy: kwh(energy.batt), share: Math.round(battShare * 100) })
        : msg("day.noBatteryUse");

  return (
    <div className="tiles">
      <Tile
        icon="pylonOff"
        tone="batt"
        title={msg("common.withoutPower")}
        value={hasGridHistory ? <Duration min={day.outageMinutes} /> : "—"}
        bar={<Timeline from={from} to={to} marks={outages} now={hasGridHistory ? now : undefined} />}
        caption={outageCaption}
      />
      <Tile
        icon="building"
        tone="ok"
        title={msg("common.used")}
        value={hasSpans ? <Value v={kwh(used(energy))} unit={msg("unit.kwh")} /> : "—"}
        bar={<SplitBar energy={known ? energy : NO_ENERGY} />}
        caption={energyCaption}
      />
    </div>
  );
}

export function DailyEnergyTotals({ totals }: { totals: DayTotals }) {
  const {
    t: msg,
    format: { k1 },
  } = useI18n();
  return (
    <>
      <KeyValues
        rows={[
          { k: msg("common.used"), v: totals.use == null ? "—" : k1.format(totals.use), unit: msg("unit.kwh") },
          { k: msg("common.gridImport"), v: totals.buy == null ? "—" : k1.format(totals.buy), unit: msg("unit.kwh") },
        ]}
      />
      <p className="foot">{msg("day.noHourly")}</p>
    </>
  );
}

export function OutageList({ day: { from, to, outages, knownMinutes: known }, now }: { day: DayModel; now: number }) {
  const {
    t: msg,
    format: { kwh, dur },
  } = useI18n();
  if (!outages.length) {
    return (
      <Card title={msg("common.outages")}>
        <Empty icon={known ? "check" : undefined}>
          {known ? msg("common.noObservedOutages") : msg("day.noOutageData")}
        </Empty>
      </Card>
    );
  }
  return (
    <Card title={msg("common.outages")} aside={msg("day.outagesToday", { count: outages.length })}>
      <ul className="outages">
        {outages.toReversed().map((o) => (
          <li key={o.from} className={o.ongoing ? "is-live" : undefined}>
            <div className="outage-head">
              <span className="outage-when num">
                {hhmm(o.from)} – {o.ongoing ? msg("common.nowLower") : o.to >= to ? "24:00" : hhmm(o.to)}
                {o.ongoing && (
                  <Pill tone="batt">
                    <i className="pulse" />
                    <span>{msg("common.ongoing")}</span>
                  </Pill>
                )}
              </span>
              <Duration min={o.minutes} />
            </div>
            <Timeline from={from} to={to} marks={[o]} now={now} />
            <p className="outage-meta">
              {o.socTo != null && (
                <span>
                  {msg("day.chargePrefix")}
                  <b className="num">{Math.round(o.socTo)}%</b>
                  <Delta n={Math.round(o.socTo) - Math.round(o.socFrom ?? o.socTo)} />
                </span>
              )}
              <span>
                {msg("day.batteryPrefix")}
                <b className="num">
                  {kwh(o.energy.batt)}
                  {"\u00a0"}
                  {msg("unit.kwh")}
                </b>
              </span>
            </p>
            <p className="sr">
              {msg("day.withoutPowerPrefix")}
              {dur(o.minutes)}.
            </p>
          </li>
        ))}
      </ul>
    </Card>
  );
}
