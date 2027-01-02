/* Choose a metric and time range. Grid voltage compares three phases. */
import { MINUTE_MS, MINUTE_S, HOUR_MIN } from "../../../shared/durations";
import { gridVoltageKey, PHASES, POINT, type PhaseName } from "../../../shared/measures";
import { GRID_ON_V } from "../../../shared/power";
import { getDeviceHistory } from "../../api/endpoints";
import { adjust, TREND_DAYS, type TrendDays, type TrendMetric } from "../../app/route";
import { PhaseMark, TrendChart, type TrendTrace } from "../../charts/TrendChart";
import { CELSIUS, hhmm, valueText } from "../../domain/format";
import { summarizeTrends } from "../../domain/trends";
import { useLoad } from "../../hooks/useLoad";
import { useOutgoing } from "../../hooks/useOutgoing";
import type { MessageId } from "../../i18n/catalog";
import { useI18n } from "../../i18n/useI18n";
import { Card } from "../../ui/Card";
import { Segmented } from "../../ui/Controls";
import { KeyValues } from "../../ui/Measure";
import { Bone, Placeholder } from "../../ui/Placeholder";
import { Empty, Failed } from "../../ui/States";

type Metric = {
  chip: MessageId;
  wide?: MessageId;
  name: MessageId;
  unit: "volts" | "%" | typeof CELSIUS;
  range?: [number, number];
  offBelow?: number;
  decimals?: 1;
} & ({ id: "grid"; key?: never } | { id: Exclude<TrendMetric, "grid">; key: string });
const METRICS: Metric[] = [
  { id: "charge", key: POINT.soc, chip: "common.charge", name: "trend.batteryCharge", unit: "%", range: [0, 100] },
  {
    id: "grid",
    chip: "common.grid",
    name: "trend.gridVoltage",
    unit: "volts",
    range: [0, 260],
    offBelow: GRID_ON_V,
    decimals: 1,
  },
  {
    id: "battery",
    key: POINT.batteryVoltage,
    chip: "common.battery",
    name: "trend.batteryVoltage",
    unit: "volts",
    decimals: 1,
  },
  {
    id: "temperature",
    key: POINT.inverterTemperature,
    chip: "trend.tempShort",
    wide: "common.temperature",
    name: "trend.inverterTemp",
    unit: CELSIUS,
  },
];
const KEYS = [
  ...METRICS.flatMap((metric) => (metric.key ? [metric.key] : PHASES.map(gridVoltageKey))),
  POINT.batteryTemperature,
];
const RANGE_LABELS = { 1: "trend.lastDay", 7: "trend.lastWeek", 30: "trend.lastMonth" } as const;

export function TrendsTab({
  sn,
  now,
  metric = "charge",
  days: range = 1,
  phases = PHASES,
}: {
  sn: string;
  now: number;
  metric?: TrendMetric;
  days?: TrendDays;
  phases?: readonly PhaseName[];
}) {
  const {
    t: msg,
    format: { k0, k1 },
  } = useI18n();
  const show = (next: { metric?: TrendMetric; days?: TrendDays; phases?: readonly PhaseName[] }) =>
    adjust({ tab: "inverter", section: "trends", metric, days: range, phases, ...next });
  const {
    data: wanted,
    failed,
    reload,
  } = useLoad(`trend:${sn}:${range}`, () => getDeviceHistory(sn, range, KEYS), {
    everyMs: range === 1 ? 10 * MINUTE_MS : 0,
  });
  const { shown: data, outgoing } = useOutgoing(wanted, failed),
    days = data?.days ?? range;
  const m = METRICS.find((x) => x.id === metric)!;
  const name = msg(m.name),
    unit = m.unit === "volts" ? msg("unit.v") : m.unit;
  const s = (key: string) => data?.series[key];
  const stepMin = data ? Math.round(data.bucketSeconds / MINUTE_S) : 0;
  const summary = data && summarizeTrends(data.series);
  function intervalDetail(time: number) {
    if (!data || days !== 1) return;
    const from = hhmm(Math.max(time, data.from));
    const to = hhmm(Math.min(time + data.bucketSeconds, data.to));
    return <span className="kv-interval">{from === to ? from : `${from}–${to}`}</span>;
  }
  const traces: TrendTrace[] =
    m.id === "grid"
      ? PHASES.map((phase) => ({
          phase,
          points: s(gridVoltageKey(phase))?.points ?? [],
          hidden: !phases.includes(phase),
        }))
      : [{ points: s(m.key)?.points ?? [] }];

  function togglePhase(phase: PhaseName) {
    show({ phases: PHASES.filter((entry) => phases.includes(entry) !== (entry === phase)) });
  }

  return (
    <>
      <Card className="span-all" title={name}>
        <div className="chart-controls">
          <Segmented
            label={msg("trend.metric")}
            options={METRICS.map(
              (x) =>
                [
                  x.id,
                  x.wide ? (
                    <>
                      <span className="label-wide">{msg(x.wide)}</span>
                      <span className="label-narrow">{msg(x.chip)}</span>
                    </>
                  ) : (
                    msg(x.chip)
                  ),
                ] as const,
            )}
            value={metric}
            onChange={(next) => show({ metric: next })}
            className="is-quiet"
          />
          <Segmented
            label={msg("common.period")}
            options={TREND_DAYS.map((days) => [days, msg(RANGE_LABELS[days])] as const)}
            value={range}
            onChange={(next) => show({ days: next })}
            className="is-quiet"
          />
        </div>
        {m.id === "grid" && (
          <div className="trend-phase-controls" role="group" aria-label={msg("trend.phaseFilter")}>
            {PHASES.map((phase) => (
              <button
                key={phase}
                type="button"
                aria-pressed={phases.includes(phase)}
                onClick={() => togglePhase(phase)}
              >
                <PhaseMark phase={phase} />
                {phase}
              </button>
            ))}
          </div>
        )}
        {!data ? (
          failed ? (
            <Failed retry={reload} />
          ) : (
            <Placeholder>
              <Bone height={260} />
            </Placeholder>
          )
        ) : (
          <div data-outgoing={outgoing}>
            {m.id === "grid" && !phases.length ? (
              <Empty>{msg("trend.selectPhase")}</Empty>
            ) : (
              <TrendChart
                name={name}
                unit={unit}
                timeWindow={data}
                now={now}
                traces={traces}
                fmt={(v) => (m.decimals ? k1 : k0).format(v)}
                days={days}
                range={m.range}
                offBelow={m.offBelow}
                interval={
                  stepMin >= HOUR_MIN
                    ? msg("trend.hours", { value: stepMin / HOUR_MIN })
                    : msg("trend.minutes", { value: stepMin })
                }
              />
            )}
          </div>
        )}
      </Card>
      {summary && (
        <Card title={msg("trend.summary", { period: msg(RANGE_LABELS[days as TrendDays]) })} className="span-all">
          <KeyValues
            rows={[
              {
                k: msg("battery.lowestCharge"),
                v: valueText(summary.lowCharge?.value, k0),
                unit: "%",
                detail: summary.lowCharge ? intervalDetail(summary.lowCharge.time) : undefined,
              },
              {
                k: msg("trend.minGrid"),
                v: valueText(summary.gridMin?.value, k1),
                unit: msg("unit.v"),
                detail: summary.gridMin ? (
                  <>
                    <span className="phase-label" data-phase={summary.gridMin.phase}>
                      {summary.gridMin.phase}
                    </span>
                    {intervalDetail(summary.gridMin.time)}
                  </>
                ) : undefined,
              },
              {
                k: msg("trend.maxInverterTemp"),
                v: valueText(summary.maxInverterTemp?.value, k0),
                unit: CELSIUS,
              },
              {
                k: msg("trend.maxBatteryTemp"),
                v: valueText(summary.maxBatteryTemp?.value, k0),
                unit: CELSIUS,
              },
            ]}
          />
        </Card>
      )}
    </>
  );
}
