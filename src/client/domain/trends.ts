import type { DeviceHistory, TrendSeries } from "../api/endpoints";

/** Give every server bucket a slot, including the ones without a measurement. */
export function trendTimeline({ from, to, bucketSeconds }: Pick<DeviceHistory, "from" | "to" | "bucketSeconds">, points: TrendSeries["points"]) {
  const first = Math.floor(from / bucketSeconds) * bucketSeconds;
  const last = Math.floor(to / bucketSeconds) * bucketSeconds;
  const values = new Map(points.map(({ t, avg }) => [t, avg]));
  return Array.from({ length: (last - first) / bucketSeconds + 1 }, (_, i) => {
    const time = first + i * bucketSeconds;
    return { time, value: values.get(time) ?? null };
  });
}
