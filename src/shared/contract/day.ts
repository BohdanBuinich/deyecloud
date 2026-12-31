/* A station day on the wire. Samples travel as columns (about a quarter of the size of
   an array of objects): `dt` holds seconds since the previous sample, power is rounded
   to whole watts, charge and voltage to a tenth. */
import * as v from "valibot";
import type { Sample } from "../power";
import { calendarDayMs } from "../siteTime";

/** A calendar date, YYYY-MM-DD. */
export const DayDate = v.pipe(
  v.string(),
  v.check((day) => calendarDayMs(day) != null, "must be a date, YYYY-MM-DD"),
);

const Measure = v.array(v.nullable(v.number()));

const SampleColumns = v.pipe(
  v.object({
    t0: v.number(),
    dt: v.array(v.number()),
    use: Measure,
    grid: Measure,
    batt: Measure,
    soc: Measure,
    volts: Measure,
  }),
  v.check(
    ({ dt, use, grid, batt, soc, volts }) => [use, grid, batt, soc, volts].every((c) => c.length === dt.length),
    "columns differ in length",
  ),
);
type SampleColumns = v.InferOutput<typeof SampleColumns>;

const GridSpan = v.object({ from: v.number(), to: v.number(), on: v.boolean() });
/** A stretch of known grid state: mains present or not. */
export type GridSpan = v.InferOutput<typeof GridSpan>;

export const DayTotals = v.object({
  use: v.nullable(v.number()),
  buy: v.nullable(v.number()),
  charge: v.nullable(v.number()),
  discharge: v.nullable(v.number()),
});
export type DayTotals = v.InferOutput<typeof DayTotals>;

/** Samples of `date` from `since` on (inclusive), or the whole day when `since` is null,
 *  with the day's grid spans and energy totals, which are always whole. */
export const DayPatch = v.object({
  date: DayDate,
  since: v.nullable(v.number()),
  samples: SampleColumns,
  grid: v.array(GridSpan),
  totals: v.nullable(DayTotals),
});
export type DayPatch = v.InferOutput<typeof DayPatch>;

/** A day as the page keeps it. */
export interface Day {
  date: string;
  points: Sample[];
  grid: GridSpan[];
  totals: DayTotals | null;
}

const watts = (x: number | null) => (x == null ? null : Math.round(x));
const tenth = (x: number | null | undefined) => (x == null ? null : Math.round(x * 10) / 10);

export function encodeSamples(samples: readonly Sample[]): SampleColumns {
  const cols: SampleColumns = { t0: samples[0]?.ts ?? 0, dt: [], use: [], grid: [], batt: [], soc: [], volts: [] };
  let prev = cols.t0;
  for (const s of samples) {
    cols.dt.push(s.ts - prev);
    prev = s.ts;
    cols.use.push(watts(s.use_power));
    cols.grid.push(watts(s.grid_power));
    cols.batt.push(watts(s.batt_power));
    cols.soc.push(tenth(s.soc));
    cols.volts.push(tenth(s.grid_v));
  }
  return cols;
}

export function decodeSamples(c: SampleColumns): Sample[] {
  let ts = c.t0;
  return c.dt.map((dt, i) => {
    ts += dt;
    return { ts, use_power: c.use[i], grid_power: c.grid[i], batt_power: c.batt[i], soc: c.soc[i], grid_v: c.volts[i] };
  });
}

/** The patch for a stored day: samples from `since` on, or all when `since` is null. */
export function dayPatch(day: Day, since: number | null): DayPatch {
  const samples = since == null ? day.points : day.points.filter((s) => s.ts >= since);
  return { date: day.date, since, samples: encodeSamples(samples), grid: day.grid, totals: day.totals };
}

/** The page's day after a patch, or "resync" when the patch starts after what the page
 *  holds (a missed update) and the page has to ask for what it lacks. */
export function applyPatch(day: Day | null, patch: DayPatch): Day | "resync" {
  const incoming = decodeSamples(patch.samples);
  if (patch.since == null) return { date: patch.date, points: incoming, grid: patch.grid, totals: patch.totals };
  const last = day?.date === patch.date ? day.points.at(-1)?.ts : undefined;
  if (day == null || last == null || last < patch.since) return "resync";
  const kept = day.points.filter((s) => s.ts < patch.since!);
  return { date: patch.date, points: [...kept, ...incoming], grid: patch.grid, totals: patch.totals };
}
