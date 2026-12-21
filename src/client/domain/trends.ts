import type { DeviceHistory, TrendSeries } from "../api/endpoints";

/** Give every server bucket a slot, including the ones without a measurement. */
export type TrendWindow = Pick<DeviceHistory, "from" | "to" | "bucketSeconds">;

export function trendTimeline({ from, to, bucketSeconds }: TrendWindow, traces: TrendSeries["points"][]) {
  const first = Math.floor(from / bucketSeconds) * bucketSeconds;
  const last = Math.floor(to / bucketSeconds) * bucketSeconds;
  const pointsByTrace = traces.map((points) => new Map(points.map(({ t, avg }) => [t, avg])));
  return Array.from({ length: (last - first) / bucketSeconds + 1 }, (_, i) => {
    const time = first + i * bucketSeconds;
    return { time, values: pointsByTrace.map((points) => points.get(time) ?? null) };
  });
}
