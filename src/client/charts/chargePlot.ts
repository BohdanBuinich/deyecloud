import { MINUTE_S } from "../../shared/durations";
import type { Sample } from "../../shared/power";

type Point = { x: number; y: number };
const GAP_S = 15 * MINUTE_S;

/** Omit points that stay within the given vertical distance of a straight segment. */
function simplify(points: Point[], tolerance: number): Point[] {
  const last = points.length - 1;
  const keep = new Uint8Array(points.length);
  keep[0] = keep[last] = 1;
  const pending: [number, number][] = [[0, last]];
  while (pending.length) {
    const [start, end] = pending.pop()!;
    const first = points[start],
      final = points[end];
    const slope = (final.y - first.y) / (final.x - first.x);
    let furthest = start,
      error = tolerance;
    for (let i = start + 1; i < end; i++) {
      const point = points[i];
      const distance = Math.abs(point.y - (first.y + (point.x - first.x) * slope));
      if (distance > error) {
        furthest = i;
        error = distance;
      }
    }
    if (furthest !== start) {
      keep[furthest] = 1;
      if (furthest - start > 1) pending.push([start, furthest]);
      if (end - furthest > 1) pending.push([furthest, end]);
    }
  }
  return points.filter((_, i) => keep[i]);
}

/** Draw the charge trend in plot coordinates. Never simplify across a telemetry gap. */
export function chargePlot(
  samples: readonly Pick<Sample, "ts" | "soc">[],
  {
    from,
    to,
    x,
    y,
  }: {
    from: number;
    to: number;
    x: (time: number) => number;
    y: (charge: number) => number;
  },
) {
  const runs: Point[][] = [];
  let previousTime = -Infinity;
  for (const { ts, soc } of samples) {
    if (soc == null || ts < from || ts >= to) continue;
    if (ts - previousTime > GAP_S) runs.push([]);
    runs[runs.length - 1].push({ x: x(ts), y: y(soc) });
    previousTime = ts;
  }

  // Keep the deviation below one charge percentage point and under one screen pixel.
  const tolerance = Math.min(0.75, Math.abs(y(1) - y(0)));
  const baseline = y(0);
  const line: string[] = [],
    area: string[] = [],
    isolated: Point[] = [];
  for (const run of runs) {
    if (run.length === 1) {
      isolated.push(run[0]);
      continue;
    }
    const vertices = simplify(run, tolerance)
      .map((p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
      .join("L");
    line.push(`M${vertices}`);
    area.push(`M${run[0].x.toFixed(1)} ${baseline}L${vertices}L${run[run.length - 1].x.toFixed(1)} ${baseline}Z`);
  }
  return { line: line.join(" "), area: area.join(" "), isolated };
}
