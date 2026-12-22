/* Battery wear from stored samples, thinned to one per five minutes. Pure.

   Usable capacity is measured, not assumed: over a continuous discharge, the energy
   delivered divided by the charge it cost is what the pack really holds:
       capacity = Σ(P·dt) / Δcharge × 100
   Only discharges count, because charging includes conversion losses. The BMS reports
   whole percents, so a stretch must cost MIN_DROP to mean anything. A day's estimate is
   the median of its stretches; the capacity now is the median of the last RECENT_DAYS. */
import type { BatteryHealth } from "../../shared/contract";
import { dayAt, dayBounds } from "../../shared/siteTime";

/** Battery power `p` in W, + discharge / − charge. */
export interface BatteryPoint { ts: number; p: number; soc: number | null }
interface KnownPoint extends BatteryPoint { soc: number }
export interface Discharge { end: number; capKwh: number; drop: number }

const FLOWING_W = 100;
const MIN_DROP = 15;
const MAX_GAP_S = 15 * 60;
const RECENT_DAYS = 10;
const MIN_READINGS = 50;
const LOW_SOC = 20;
/** No pack moves faster than this many percent in five minutes. A bigger step is a glitch,
    such as a missing reading stored as 0. A real 0 % is reached step by step. */
const MAX_STEP = 15;

const isKnown = (p: BatteryPoint): p is KnownPoint => p.soc != null;
const round1 = (n: number) => Math.round(n * 10) / 10;
const median = (values: number[]): number | null => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? null;
/** Energy between two readings (kWh), the power changing evenly from one to the other. */
const energyBetween = (a: BatteryPoint, b: BatteryPoint) => ((a.p + b.p) / 2) * (b.ts - a.ts) / 3.6e6;

/** The points with charge jumps no battery can make marked unknown. */
function withoutGlitches(points: BatteryPoint[]): BatteryPoint[] {
  let last: KnownPoint | null = null;
  return points.map((p) => {
    if (!isKnown(p)) return p;
    if (last && Math.abs(p.soc - last.soc) > MAX_STEP * Math.max(1, (p.ts - last.ts) / 300)) return { ...p, soc: null };
    last = p;
    return p;
  });
}

/** Unbroken discharges deep enough to measure the capacity by. */
export function discharges(points: BatteryPoint[]): Discharge[] {
  const found: Discharge[] = [];
  let run: { first: KnownPoint; last: KnownPoint; kwh: number } | null = null;
  const finish = () => {
    if (!run) return;
    const drop = run.first.soc - run.last.soc;
    if (drop >= MIN_DROP && run.kwh > 0) found.push({ end: run.last.ts, drop, capKwh: (run.kwh / drop) * 100 });
    run = null;
  };
  for (const p of points) {
    const flowing = isKnown(p) && p.p > FLOWING_W;
    if (run && flowing && p.ts - run.last.ts <= MAX_GAP_S && p.soc <= run.last.soc) {
      run = { first: run.first, last: p, kwh: run.kwh + energyBetween(run.last, p) };
      continue;
    }
    finish();
    if (flowing) run = { first: p, last: p, kwh: 0 };
  }
  finish();
  return found;
}

/** Values grouped by the station day of their time; the values come oldest first. */
function byDay<T>(items: T[], at: (item: T) => number, zone: string): T[][] {
  const days: T[][] = [];
  let end = -Infinity;
  for (const item of items) {
    if (at(item) >= end) {
      end = dayBounds(dayAt(at(item), zone), zone)[1];
      days.push([]);
    }
    days[days.length - 1].push(item);
  }
  return days;
}

/** Null when the window shows no battery at work. `ratedKwh` is null when the rating is unknown. */
export function batteryHealth(raw: BatteryPoint[], ratedKwh: number | null, days: number, zone: string): BatteryHealth | null {
  const points = withoutGlitches(raw);
  const known = points.filter(isKnown);
  if (known.length < MIN_READINGS || !points.some((p) => Math.abs(p.p) > FLOWING_W)) return null;

  const estimates = byDay(discharges(points), (d) => d.end, zone).map((day) => median(day.map((d) => d.capKwh))!);
  const capKwh = median(estimates.slice(-RECENT_DAYS));

  let delivered = 0;
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1], points[i]];
    if (b.ts - a.ts <= MAX_GAP_S) delivered += energyBetween({ ...a, p: Math.max(0, a.p) }, { ...b, p: Math.max(0, b.p) });
  }

  const ranges = byDay(known, (p) => p.ts, zone).map((day) => day.map((p) => p.soc)).map((soc) => ({ min: Math.min(...soc), max: Math.max(...soc) }));
  const full = ratedKwh ?? capKwh;
  return {
    days, ratedKwh, capKwh,
    soh: ratedKwh && capKwh ? Math.round((capKwh / ratedKwh) * 100) : null,
    cycles: full ? round1(delivered / full) : null,
    dod: {
      avg: Math.round(ranges.reduce((sum, r) => sum + r.max - r.min, 0) / ranges.length),
      minSoc: Math.min(...ranges.map((r) => r.min)),
      lowDays: ranges.filter((r) => r.min < LOW_SOC).length,
    },
  };
}
