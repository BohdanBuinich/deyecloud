import { batteryFlow } from "../../../shared/power";
import { dayOf, hhmm } from "../../domain/format";
import type { NowState } from "../../domain/now";
import { useI18n } from "../../i18n/useI18n";
import { Icon, type IconName } from "../../ui/Icon";

/** The forecast column: a label, one big value, one line of context. */
export function Fact({ icon, label, value, note }: { icon?: IconName; label: string; value: string; note?: string }) {
  return (
    <dl className="fact">
      <dt className="fact-label">{icon && <Icon name={icon} />}{label}</dt>
      <dd className="fact-value num">{value}</dd>
      {note && <dd className="fact-note">{note}</dd>}
    </dl>
  );
}

const ABOUT = "≈\u00a0";
/** Past this many hours a clock time is ambiguous. */
const LONG_H = 18;

export function BatteryForecast({ status: s, now }: { status: NowState; now: number }) {
  const { t: msg, format: { dayLabel, dur, kwText, whenText } } = useI18n();
  const currentDay = dayOf(now);
  const f = s.forecast;
  if (f.empty) {
    const { from, to } = f.empty;
    // Past the horizon there is no honest number, only "longer than".
    if (to.beyond) return <Fact icon="battery" label={msg("now.lastsFor")} value={msg("now.moreThan", { duration: dur(from.hours * 60) })}
      note={msg("now.downToCutoff", { cutoff: s.cutoffSoc })} />;
    if (to.hours > LONG_H) {
      // A clock time a day or more away reads as today: give hours instead.
      const [a, b] = [Math.round(from.hours), Math.round(to.hours)];
      return <Fact icon="battery" label={msg("now.lastsFor")} value={`${ABOUT}${a === b ? msg("now.hours", { hours: b }) : msg("now.hoursRange", { from: a, to: b })}`}
        note={msg("now.downToCutoff", { cutoff: s.cutoffSoc })} />;
    }
    const fromTime = whenText(from.at, currentDay);
    const one = to.at - from.at < 15 * 60;
    const toTime = dayOf(to.at) === dayOf(from.at) ? hhmm(to.at) : whenText(to.at, currentDay);
    return <Fact icon="battery" label={msg("now.estimatedUntil")}
      value={ABOUT + (one ? fromTime : `${fromTime}–${toTime}`)}
      note={one ? msg("now.untilCutoff", { duration: dur(from.hours * 60), cutoff: s.cutoffSoc })
        : msg("now.untilCutoffRange", { from: dur(from.hours * 60), to: dur(to.hours * 60), cutoff: s.cutoffSoc })} />;
  }
  const reserve = f.reserve && (f.reserve.beyond ? msg("now.moreThan", { duration: dur(f.reserve.hours * 60) }) : `${ABOUT}${dur(f.reserve.hours * 60)}`);
  if (f.full) {
    const fullDay = dayOf(f.full.at);
    const note = [fullDay === currentDay ? null : dayLabel(fullDay), reserve ? msg("now.reserveEstimate", { duration: reserve }) : null];
    return <Fact icon="up" label={msg("now.fullAt")} value={ABOUT + hhmm(f.full.at)} note={note.filter(Boolean).join(" · ")} />;
  }
  if (reserve) return <Fact icon="battery" label={msg("now.reserve")} value={reserve} note={msg("now.atCurrentUsage")} />;
  const flow = batteryFlow(s.battW ?? 0);
  if (s.battW != null && flow !== "idle") return (
    <Fact icon="battery" label={msg(flow === "discharging" ? "flow.fromBattery" : "flow.toBattery")}
      value={kwText(Math.abs(s.battW))} note={s.gridOn === false ? msg("now.noEstimate") : undefined} />
  );
  if (s.gridOn === false) return <Fact icon="battery" label={msg("flow.fromBattery")} value="—" note={msg("now.noEstimate")} />;
  const batteryState = s.soc != null && s.soc >= 99 ? "now.full" : s.battW == null ? "now.unknown" : "now.standby";
  return <Fact icon="battery" label={msg("common.battery")} value={msg(batteryState)} />;
}
