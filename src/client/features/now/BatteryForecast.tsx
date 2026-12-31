/* The battery's future beside its charge: when it runs out, when it is full, or how long it
   would last. Without a forecast, what it does now. The value is always one line: the label
   leads up to it ("Full at", "Full on 25 Dec at"), so a clock time never reads as a duration. */
import type { Forecast } from "../../../shared/contract";
import { HOUR_MIN, MINUTE_S } from "../../../shared/durations";
import { batteryFlow } from "../../../shared/power";
import { dayOf, hhmm, minutesUntil, NBSP, NO_VALUE, siteOffsetMinutes } from "../../domain/format";
import type { NowState } from "../../domain/now";
import { useI18n } from "../../i18n/useI18n";
import { Fact } from "./Hero";

const ABOUT = `≈${NBSP}`;
/** Past this many hours a clock time is ambiguous: the day after reads as today. */
const LONG_H = 18;
/** Past this many hours there is no honest number, only "longer than". */
const HORIZON_H = 96;
/** From this many hours on, minutes would claim more than is known. */
const WHOLE_H = 3;
/** Ends closer than this (s) are one time. */
const SAME_TIME_S = 15 * MINUTE_S;

const roundLongDuration = (minutes: number) =>
  minutes < WHOLE_H * HOUR_MIN ? minutes : Math.round(minutes / HOUR_MIN) * HOUR_MIN;

/** Off mains: until when the battery lasts. */
function Remaining({ empty: end, now }: { empty: NonNullable<Forecast["empty"]>; now: number }) {
  const {
    t: msg,
    format: { dayRangeShort, dayShort, dur },
  } = useI18n();
  const cutoff = end.cutoffSoc;
  const from = Math.max(end.from, now),
    to = Math.max(end.to, now);
  const soonest = minutesUntil(from, now),
    latest = minutesUntil(to, now);
  if (latest > LONG_H * HOUR_MIN) {
    const [a, b] = [Math.round(soonest / HOUR_MIN), Math.round(latest / HOUR_MIN)];
    const value =
      latest > HORIZON_H * HOUR_MIN
        ? msg("now.moreThan", { duration: dur(Math.min(soonest, HORIZON_H * HOUR_MIN)) })
        : ABOUT + (a === b ? msg("now.hours", { hours: b }) : msg("now.hoursRange", { from: a, to: b }));
    return <Fact icon="battery" label={msg("now.lastsFor")} value={value} note={msg("now.downToCutoff", { cutoff })} />;
  }
  const singleTime = to - from < SAME_TIME_S;
  // An offset change can make a future clock time ambiguous, or reverse the displayed range.
  const currentOffset = siteOffsetMinutes(now);
  if (siteOffsetMinutes(from) !== currentOffset || siteOffsetMinutes(to) !== currentOffset) {
    const first = dur(roundLongDuration(soonest)),
      last = dur(roundLongDuration(latest));
    const duration = singleTime || first === last ? first : msg("now.durationRange", { from: first, to: last });
    return (
      <Fact
        icon="battery"
        label={msg("now.lastsFor")}
        value={ABOUT + duration}
        note={msg("now.downToCutoff", { cutoff })}
      />
    );
  }

  const startDay = dayOf(from);
  const endDay = singleTime ? startDay : dayOf(to);
  const date =
    startDay !== endDay ? dayRangeShort(startDay, endDay) : startDay !== dayOf(now) ? dayShort(startDay) : undefined;
  const time = singleTime ? hhmm(from) : `${hhmm(from)}–${hhmm(to)}`;
  const note = singleTime
    ? msg("now.untilCutoff", { duration: dur(soonest), cutoff })
    : msg("now.untilCutoffRange", {
        from: dur(roundLongDuration(soonest)),
        to: dur(roundLongDuration(latest)),
        cutoff,
      });
  return (
    <Fact
      icon="battery"
      label={date ? msg("now.lastsUntilDay", { day: date }) : msg("now.lastsUntil")}
      value={ABOUT + time}
      note={note}
    />
  );
}

/** No forecast: what the battery does now. */
function Doing({ status: { gridOn, battW, soc } }: { status: NowState }) {
  const {
    t: msg,
    format: { kwText },
  } = useI18n();
  const flow = batteryFlow(battW ?? 0),
    noEstimate = gridOn === false ? msg("now.noEstimate") : undefined;
  if (battW != null && flow !== "idle") {
    return (
      <Fact
        icon="battery"
        label={msg(flow === "discharging" ? "flow.fromBattery" : "flow.toBattery")}
        value={kwText(Math.abs(battW))}
        note={noEstimate}
      />
    );
  }
  if (noEstimate) return <Fact icon="battery" label={msg("flow.fromBattery")} value={NO_VALUE} note={noEstimate} />;
  return (
    <Fact
      icon="battery"
      label={msg("common.battery")}
      value={msg(soc != null && soc >= 99 ? "now.full" : battW == null ? "now.unknown" : "now.standby")}
    />
  );
}

export function BatteryForecast({ status, now }: { status: NowState; now: number }) {
  const {
    t: msg,
    format: { dayShort, dur },
  } = useI18n();
  const { empty, full, reserveHours } = status.forecast;
  if (empty) return <Remaining empty={empty} now={now} />;
  const reserve =
    reserveHours == null
      ? null
      : reserveHours > HORIZON_H
        ? msg("now.moreThan", { duration: dur(HORIZON_H * HOUR_MIN) })
        : ABOUT + dur(roundLongDuration(reserveHours * HOUR_MIN));
  if (full != null) {
    // A charge slower than usual is full any minute now, never in the past.
    const at = Math.max(full, now),
      day = dayOf(at);
    const note = reserve ? msg("now.reserveEstimate", { duration: reserve }) : undefined;
    if (siteOffsetMinutes(at) !== siteOffsetMinutes(now)) {
      return (
        <Fact
          icon="up"
          label={msg("now.fullIn")}
          value={ABOUT + dur(roundLongDuration(minutesUntil(at, now)))}
          note={note}
        />
      );
    }
    const label = day === dayOf(now) ? msg("now.fullAt") : msg("now.fullOnDay", { day: dayShort(day) });
    return <Fact icon="up" label={label} value={ABOUT + hhmm(at)} note={note} />;
  }
  if (reserve) return <Fact icon="battery" label={msg("now.reserve")} value={reserve} note={msg("now.atUsualUsage")} />;
  return <Doing status={status} />;
}
