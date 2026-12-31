/* One station day as the screens draw it: every hour's energy by source and charge, the
   outages, and the totals. The station's spans give the grid state, the samples the rest. */
import type { Day } from "../../shared/contract";
import { MINUTE_S } from "../../shared/durations";
import { gridMinutes, SAMPLE_SPAN_S, socAt, type Span } from "../../shared/power";
import type { HourSlots } from "../../shared/siteTime";
import { addUp, energyBetween, NO_ENERGY, supplies, type Energy } from "./energy";

interface Hour {
  from: number;
  to: number;
  future: boolean;
  /** The grid state is known for a part of the hour at least. */
  known: boolean;
  energy: Energy;
  /** Charge at the start and at the end. */
  socFrom: number | null;
  socTo: number | null;
}

interface Outage {
  from: number;
  to: number;
  minutes: number;
  ongoing: boolean;
  socFrom: number | null;
  socTo: number | null;
  energy: Energy;
}

export interface DayModel {
  from: number;
  to: number;
  hours: Hour[];
  energy: Energy;
  /** On, off and unknown stretches, without gaps between them. */
  spans: Span[];
  outages: Outage[];
  outageMinutes: number;
  /** Minutes so far the grid state is known for. */
  knownMinutes: number;
}

/** The newest state is taken to last until now while the newest sample is younger than this. */
const ONGOING_WITHIN_S = 2 * SAMPLE_SPAN_S;

/** The station's spans with the time between them marked unknown; the newest one lasts
 *  until `until` when it reaches the newest sample. */
function wholeSpans(known: Day["grid"], lastSampleAt: number, until: number | null): Span[] {
  const out: Span[] = [];
  for (const span of known) {
    const previous = out.at(-1);
    if (previous && span.from > previous.to) out.push({ from: previous.to, to: span.from, on: null });
    out.push({ ...span });
  }
  const last = out.at(-1);
  if (last && until != null && last.to >= lastSampleAt) last.to = Math.max(last.to, until);
  return out;
}

export function dayModel(
  { points, grid }: Pick<Day, "points" | "grid">,
  { starts, end }: HourSlots,
  now: number,
): DayModel {
  const start = starts[0];
  const lastSampleAt = points.at(-1)?.ts ?? start;
  const ongoingUntil = points.length && now - lastSampleAt <= ONGOING_WITHIN_S ? Math.min(now, end) : null;
  const spans = wholeSpans(grid, lastSampleAt, ongoingUntil),
    flows = supplies(points, spans);
  const socEnding = (at: number) => socAt(points, Math.min(at, lastSampleAt));

  const hours = starts.map((from, i): Hour => {
    const to = starts[i + 1] ?? end;
    if (from >= now) return { from, to, future: true, known: false, energy: NO_ENERGY, socFrom: null, socTo: null };
    const until = Math.min(to, now);
    return {
      from,
      to,
      future: false,
      known: gridMinutes(spans, from, until).known > 0,
      energy: energyBetween(flows, from, until),
      socFrom: socAt(points, from),
      socTo: socEnding(until),
    };
  });
  const outages = spans
    .filter((s) => s.on === false)
    .map(({ from, to }): Outage => ({
      from,
      to,
      minutes: Math.round((to - from) / MINUTE_S),
      ongoing: ongoingUntil != null && to >= ongoingUntil,
      socFrom: socAt(points, from),
      socTo: socEnding(to),
      energy: energyBetween(flows, from, to),
    }));
  return {
    from: start,
    to: end,
    hours,
    spans,
    outages,
    energy: addUp(hours.map((h) => h.energy)),
    outageMinutes: outages.reduce((total, o) => total + o.minutes, 0),
    knownMinutes: gridMinutes(spans, start, Math.min(end, now)).known,
  };
}
