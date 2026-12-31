import type { DeviceHistory, TrendPoint, TrendSeries } from "../../shared/contract";
import { gridVoltageKey, PHASES, POINT } from "../../shared/measures";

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

function extreme(
  series: TrendSeries | undefined,
  kind: "min" | "max",
  valueOf: (point: TrendPoint) => number | null = (point) => point[kind],
) {
  let best: { value: number; time: number } | undefined;
  for (const point of series?.points ?? []) {
    const value = valueOf(point);
    if (value != null && (!best || (kind === "min" ? value < best.value : value > best.value)))
      best = { value, time: point.t };
  }
  return best;
}

export function summarizeTrends(series: DeviceHistory["series"]) {
  const gridMin = PHASES.flatMap((phase) => {
    const minimum = extreme(series[gridVoltageKey(phase)], "min", ({ minOn }) => minOn ?? null);
    return minimum ? [{ ...minimum, phase }] : [];
  }).sort((a, b) => a.value - b.value)[0];
  return {
    gridMin,
    lowCharge: extreme(series[POINT.soc], "min"),
    maxInverterTemp: extreme(series[POINT.inverterTemperature], "max"),
    maxBatteryTemp: extreme(series[POINT.batteryTemperature], "max"),
  };
}
