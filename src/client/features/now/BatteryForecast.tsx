/* The battery's future beside its charge: when it runs out, when it is full, or how long it
   would last. Without a forecast, what it does now. */
import type { Forecast } from "../../../shared/contract";
import { batteryFlow } from "../../../shared/power";
import { dayOf, hhmm, minutesUntil } from "../../domain/format";
import type { NowState } from "../../domain/now";
import { useI18n } from "../../i18n/useI18n";
import { Fact } from "./Hero";

const ABOUT = "≈\u00a0";
/** Past this many hours a clock time is ambiguous: the day after reads as today. */
const LONG_H = 18;
/** Past this many hours there is no honest number, only "longer than". */
const HORIZON_H = 96;
/** From this many hours on, minutes would claim more than is known. */
const WHOLE_H = 3;
/** Ends closer than this (s) are one time. */
const SAME_TIME_S = 15 * 60;

/** Off mains: until when the battery lasts. */
function Remaining({ empty: { cutoffSoc: cutoff, ...end }, now }: { empty: NonNullable<Forecast["empty"]>; now: number }) {
  const { t: msg, format: { dur, whenText } } = useI18n();
  const from = Math.max(end.from, now), to = Math.max(end.to, now);
  const soonest = minutesUntil(from, now), latest = minutesUntil(to, now);
  if (latest > LONG_H * 60) {
    const [a, b] = [Math.round(soonest / 60), Math.round(latest / 60)];
    const value = latest > HORIZON_H * 60 ? msg("now.moreThan", { duration: dur(Math.min(soonest, HORIZON_H * 60)) })
      : ABOUT + (a === b ? msg("now.hours", { hours: b }) : msg("now.hoursRange", { from: a, to: b }));
    return <Fact icon="battery" label={msg("now.lastsFor")} value={value} note={msg("now.downToCutoff", { cutoff })} />;
  }
  const today = dayOf(now), fromTime = whenText(from, today);
  if (to - from < SAME_TIME_S) {
    return <Fact icon="battery" label={msg("now.estimatedUntil")} value={ABOUT + fromTime} note={msg("now.untilCutoff", { duration: dur(soonest), cutoff })} />;
  }
  const toTime = dayOf(to) === dayOf(from) ? hhmm(to) : whenText(to, today);
  return <Fact icon="battery" label={msg("now.estimatedUntil")} value={`${ABOUT}${fromTime}–${toTime}`}
    note={msg("now.untilCutoffRange", { from: dur(soonest), to: dur(latest), cutoff })} />;
}

/** No forecast: what the battery does now. */
function Doing({ status: { gridOn, battW, soc } }: { status: NowState }) {
  const { t: msg, format: { kwText } } = useI18n();
  const flow = batteryFlow(battW ?? 0), noEstimate = gridOn === false ? msg("now.noEstimate") : undefined;
  if (battW != null && flow !== "idle") {
    return <Fact icon="battery" label={msg(flow === "discharging" ? "flow.fromBattery" : "flow.toBattery")} value={kwText(Math.abs(battW))} note={noEstimate} />;
  }
  if (noEstimate) return <Fact icon="battery" label={msg("flow.fromBattery")} value="—" note={noEstimate} />;
  return <Fact icon="battery" label={msg("common.battery")} value={msg(soc != null && soc >= 99 ? "now.full" : battW == null ? "now.unknown" : "now.standby")} />;
}

export function BatteryForecast({ status, now }: { status: NowState; now: number }) {
  const { t: msg, format: { dayLabel, dur } } = useI18n();
  const { empty, full, reserveHours } = status.forecast;
  if (empty) return <Remaining empty={empty} now={now} />;
  const reserve = reserveHours == null ? null
    : reserveHours > HORIZON_H ? msg("now.moreThan", { duration: dur(HORIZON_H * 60) }) : ABOUT + dur((reserveHours < WHOLE_H ? reserveHours : Math.round(reserveHours)) * 60);
  if (full != null) {
    // A charge slower than usual is full any minute now, never in the past.
    const at = Math.max(full, now), day = dayOf(at);
    const note = [day === dayOf(now) ? null : dayLabel(day), reserve && msg("now.reserveEstimate", { duration: reserve })];
    return <Fact icon="up" label={msg("now.fullAt")} value={ABOUT + hhmm(at)} note={note.filter(Boolean).join(" · ")} />;
  }
  if (reserve) return <Fact icon="battery" label={msg("now.reserve")} value={reserve} note={msg("now.atUsualUsage")} />;
  return <Doing status={status} />;
}
