/* Choose a metric and time range. Grid voltage compares three phases. */
import { useState } from "preact/hooks";
import { MINUTE_MS, MINUTE_S, HOUR_MIN } from "../../../shared/durations";
import { gridVoltageKey, PHASES, POINT, type PhaseName } from "../../../shared/measures";
import { GRID_ON_V } from "../../../shared/power";
import { getDeviceHistory } from "../../api/endpoints";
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
} & ({ id: "grid"; key?: never } | { id: "soc" | "bv" | "temp"; key: string });
const METRICS: Metric[] = [
  { id: "soc", key: POINT.soc, chip: "common.charge", name: "trend.batteryCharge", unit: "%", range: [0, 100] },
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
    id: "bv",
    key: POINT.batteryVoltage,
    chip: "common.battery",
    name: "trend.batteryVoltage",
    unit: "volts",
    decimals: 1,
  },
  {
    id: "temp",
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
const RANGES = [
  [1, "trend.lastDay"],
  [7, "trend.lastWeek"],
  [30, "trend.lastMonth"],
] as const;

export function TrendsTab({ sn, now }: { sn: string; now: number }) {
  const {
    t: msg,
    format: { k0, k1 },
  } = useI18n();
  const [range, setRange] = useState<number>(1);
  const [id, setId] = useState<Metric["id"]>("soc");
  const [visiblePhases, setVisiblePhases] = useState<readonly PhaseName[]>(PHASES);
  const {
    data: wanted,
    failed,
    reload,
  } = useLoad(`trend:${sn}:${range}`, () => getDeviceHistory(sn, range, KEYS), {
    everyMs: range === 1 ? 10 * MINUTE_MS : 0,
  });
  const { shown: data, outgoing } = useOutgoing(wanted, failed),
    days = data?.days ?? range;
  const m = METRICS.find((x) => x.id === id)!;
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
          hidden: !visiblePhases.includes(phase),
        }))
      : [{ points: s(m.key)?.points ?? [] }];

  function togglePhase(phase: PhaseName) {
    setVisiblePhases((shown) => (shown.includes(phase) ? shown.filter((entry) => entry !== phase) : [...shown, phase]));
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
            value={id}
            onChange={setId}
            className="is-quiet"
          />
          <Segmented
            label={msg("common.period")}
            options={RANGES.map(([days, label]) => [days, msg(label)] as const)}
            value={range}
            onChange={setRange}
            className="is-quiet"
          />
        </div>
        {m.id === "grid" && (
          <div className="trend-phase-controls" role="group" aria-label={msg("trend.phaseFilter")}>
            {PHASES.map((phase) => (
              <button
                key={phase}
                type="button"
                aria-pressed={visiblePhases.includes(phase)}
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
            {m.id === "grid" && !visiblePhases.length ? (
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
        <Card title={msg("trend.summary", { period: msg(RANGES.find(([d]) => d === days)![1]) })} className="span-all">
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
