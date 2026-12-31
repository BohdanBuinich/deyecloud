/* What the stored samples (one per Deye reading) say about the mains and the battery: the
   rules the station stores by and the pages draw by. */
import { MINUTE_S, HOUR_S } from "./durations";

export interface Sample {
  ts: number;
  use_power: number | null;
  /** + import / − export. */
  grid_power: number | null;
  /** + discharge / − charge (Deye's sign). */
  batt_power: number | null;
  soc: number | null;
  /** Highest grid phase voltage; null when the inverter did not report it. */
  grid_v: number | null;
}

/** A grid phase above this is "power is on". Below it the inverter sees no mains. */
export const GRID_ON_V = 150;
/** Power below this (W) is noise, not a flow. */
export const FLOW_W = 30;
/** One sample stands for the time until the next one, but never longer than this. */
export const SAMPLE_SPAN_S = 10 * MINUTE_S;
/** The newest sample has no next one yet: it stands for this long. */
const LAST_SPAN_S = SAMPLE_SPAN_S / 2;

/** Watt-seconds in a kilowatt-hour. */
export const JOULES_PER_KWH = 1000 * HOUR_S;

export type BatteryFlow = "charging" | "discharging" | "idle";

export const batteryFlow = (watts: number): BatteryFlow =>
  watts > FLOW_W ? "discharging" : watts < -FLOW_W ? "charging" : "idle";

/** Is mains present at this sample? null = the sample cannot tell. */
export function gridOn({
  grid_v,
  grid_power,
  batt_power,
}: Pick<Sample, "grid_v" | "grid_power" | "batt_power">): boolean | null {
  if (grid_v != null) return grid_v >= GRID_ON_V;
  // Without a voltage: importing means mains is there, and so does charging (there is no
  // solar here); the battery carrying the house with nothing from the grid means it is not.
  if (grid_power != null && Math.abs(grid_power) > FLOW_W) return true;
  const flow = batt_power == null ? "idle" : batteryFlow(batt_power);
  return flow === "idle" ? null : flow === "charging";
}

/** A stretch of one grid state; null = unknown. */
export interface Span {
  from: number;
  to: number;
  on: boolean | null;
}

/** When the sample at `i` stops standing for the building's state. */
export const sampleEnd = (samples: readonly Pick<Sample, "ts">[], i: number, until?: number): number => {
  const { ts } = samples[i];
  const next = samples[i + 1]?.ts ?? (until == null ? ts + LAST_SPAN_S : Math.max(ts, until));
  return Math.min(next, ts + SAMPLE_SPAN_S);
};

/** Consecutive samples merged into on / off / unknown stretches. A gap in the data longer
 *  than SAMPLE_SPAN_S becomes an unknown stretch; an ambiguous sample keeps the state
 *  before it. The newest sample holds until `until`. */
export function spans(samples: readonly Sample[], until: number): Span[] {
  const out: Span[] = [];
  const push = (from: number, to: number, on: boolean | null) => {
    if (to <= from) return;
    const last = out.at(-1);
    if (last?.on === on && last.to === from) last.to = to;
    else out.push({ from, to, on });
  };
  let on: boolean | null = null;
  samples.forEach((sample, i) => {
    on = gridOn(sample) ?? on;
    const end = sampleEnd(samples, i, until);
    push(sample.ts, end, on);
    push(end, samples[i + 1]?.ts ?? until, null);
  });
  return out;
}

/** Seconds of a span inside the half-open interval [from, to). */
export const overlapSeconds = (span: Pick<Span, "from" | "to">, from: number, to: number) =>
  Math.max(0, Math.min(span.to, to) - Math.max(span.from, from));

/** Minutes without mains inside [from, to), and how many minutes the state is known for. */
export function gridMinutes(stretches: readonly Span[], from: number, to: number): { out: number; known: number } {
  let out = 0,
    known = 0;
  for (const s of stretches) {
    if (s.on == null) continue;
    const seconds = overlapSeconds(s, from, to);
    known += seconds;
    if (!s.on) out += seconds;
  }
  return { out: Math.round(out / MINUTE_S), known: Math.round(known / MINUTE_S) };
}

/** Battery charge at time `t`: linear between the samples around it, null across a gap. */
export function socAt(samples: readonly Sample[], t: number): number | null {
  const before = samples.findLast((s) => s.soc != null && s.ts <= t);
  const after = samples.find((s) => s.soc != null && s.ts > t);
  if (before?.soc != null && after?.soc != null && after.ts - before.ts <= 2 * SAMPLE_SPAN_S) {
    return before.soc + ((after.soc - before.soc) * (t - before.ts)) / (after.ts - before.ts);
  }
  if (before && t - before.ts <= SAMPLE_SPAN_S) return before.soc;
  if (after && after.ts - t <= SAMPLE_SPAN_S) return after.soc;
  return null;
}
