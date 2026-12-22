/* One station day as the screens draw it: every hour's energy by source and charge, the
   outages, and the totals. The station's spans give the grid state, the samples the rest. */
import type { Day } from "../../shared/contract";
import { gridMinutes, SAMPLE_SPAN_S, sampleEnd, socAt, type Sample, type Span } from "../../shared/power";
import type { HourSlots } from "../../shared/siteTime";

/** Energy used (kWh), by where it came from. */
interface Energy { grid: number; batt: number }

export interface Hour extends Energy {
  from: number;
  to: number;
  future: boolean;
  /** The grid state is known for a part of the hour at least. */
  known: boolean;
  /** Charge at the start and at the end. */
  socFrom: number | null;
  socTo: number | null;
}

export interface Outage {
  from: number;
  to: number;
  minutes: number;
  ongoing: boolean;
  socFrom: number | null;
  socTo: number | null;
  batt: number;
}

export interface DayModel extends Energy {
  from: number;
  to: number;
  hours: Hour[];
  /** On, off and unknown stretches, without gaps between them. */
  spans: Span[];
  outages: Outage[];
  outageMinutes: number;
  /** Minutes so far the grid state is known for. */
  knownMinutes: number;
}

const JOULES_PER_KWH = 3.6e6;
/** The newest state is taken to last until now while the newest sample is younger than this. */
const ONGOING_WITHIN_S = 2 * SAMPLE_SPAN_S;

/** Energy used inside [from, to). */
export function energyBySource(samples: readonly Sample[], from: number, to: number): Energy {
  let grid = 0, batt = 0;
  samples.forEach((s, i) => {
    const seconds = Math.max(0, Math.min(sampleEnd(samples, i), to) - Math.max(s.ts, from));
    const use = Math.max(0, s.use_power ?? 0);
    const fromBattery = Math.min(use, Math.max(0, s.batt_power ?? 0));
    batt += fromBattery * seconds / JOULES_PER_KWH;
    grid += (use - fromBattery) * seconds / JOULES_PER_KWH;
  });
  return { grid, batt };
}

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

const sum = <T>(items: readonly T[], value: (item: T) => number) => items.reduce((total, item) => total + value(item), 0);

export function dayModel({ points, grid }: Pick<Day, "points" | "grid">, { starts, end }: HourSlots, now: number): DayModel {
  const start = starts[0];
  const lastSampleAt = points.at(-1)?.ts ?? start;
  const ongoingUntil = points.length && now - lastSampleAt <= ONGOING_WITHIN_S ? Math.min(now, end) : null;
  const spans = wholeSpans(grid, lastSampleAt, ongoingUntil);
  const socEnding = (at: number) => socAt(points, Math.min(at, lastSampleAt));

  const hours = starts.map((from, i): Hour => {
    const to = starts[i + 1] ?? end;
    if (from >= now) return { from, to, future: true, known: false, grid: 0, batt: 0, socFrom: null, socTo: null };
    const until = Math.min(to, now);
    return {
      from, to, future: false, known: gridMinutes(spans, from, until).known > 0,
      ...energyBySource(points, from, until), socFrom: socAt(points, from), socTo: socEnding(until),
    };
  });
  const outages = spans.filter((s) => s.on === false).map(({ from, to }): Outage => ({
    from, to, minutes: Math.round((to - from) / 60), ongoing: ongoingUntil != null && to >= ongoingUntil,
    socFrom: socAt(points, from), socTo: socEnding(to), batt: energyBySource(points, from, to).batt,
  }));
  return {
    from: start, to: end, hours, spans, outages,
    grid: sum(hours, (h) => h.grid),
    batt: sum(hours, (h) => h.batt),
    outageMinutes: sum(outages, (o) => o.minutes),
    knownMinutes: gridMinutes(spans, start, Math.min(end, now)).known,
  };
}
