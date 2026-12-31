/* Choose a metric and time range. Grid voltage compares three phases. */
import { useState } from "preact/hooks";
import { GRID_ON_V } from "../../../shared/power";
import { getDeviceHistory } from "../../api/endpoints";
import { PhaseMark, TrendChart, type TrendTrace } from "../../charts/TrendChart";
import { hhmm } from "../../domain/format";
import { GRID_PHASES, summarizeTrends, voltageKey, type GridPhase } from "../../domain/trends";
import { useI18n } from "../../i18n/useI18n";
import type { MessageId } from "../../i18n/catalog";
import { Card } from "../../ui/Card";
import { Segmented } from "../../ui/Controls";
import { KeyValues } from "../../ui/Measure";
import { Bone, Placeholder } from "../../ui/Placeholder";
import { Empty, Failed } from "../../ui/States";
import { useOutgoing } from "../../hooks/useOutgoing";
import { useLoad } from "../../hooks/useLoad";

type Metric = {
  chip: MessageId;
  wide?: MessageId;
  name: MessageId;
  unit: "volts" | "%" | "°C";
  range?: [number, number];
  offBelow?: number;
  decimals?: 1;
} & ({ id: "grid"; key?: never } | { id: "soc" | "bv" | "temp"; key: string });
const METRICS: Metric[] = [
  { id: "soc", key: "SOC", chip: "common.charge", name: "trend.batteryCharge", unit: "%", range: [0, 100] },
  {
    id: "grid",
    chip: "common.grid",
    name: "trend.gridVoltage",
    unit: "volts",
    range: [0, 260],
    offBelow: GRID_ON_V,
    decimals: 1,
  },
  { id: "bv", key: "BatteryVoltage", chip: "common.battery", name: "trend.batteryVoltage", unit: "volts", decimals: 1 },
  {
    id: "temp",
    key: "AC Temperature",
    chip: "trend.tempShort",
    wide: "common.temperature",
    name: "trend.inverterTemp",
    unit: "°C",
  },
];
const KEYS = [
  ...METRICS.flatMap((metric) => (metric.key ? [metric.key] : GRID_PHASES.map(voltageKey))),
  "Temperature- Battery",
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
  const [visiblePhases, setVisiblePhases] = useState<readonly GridPhase[]>(GRID_PHASES);
  const {
    data: wanted,
    failed,
    reload,
  } = useLoad(`trend:${sn}:${range}`, () => getDeviceHistory(sn, range, KEYS), {
    everyMs: range === 1 ? 10 * 60_000 : 0,
  });
  const { shown: data, outgoing } = useOutgoing(wanted, failed),
    days = data?.days ?? range;
  const m = METRICS.find((x) => x.id === id)!;
  const name = msg(m.name),
    unit = m.unit === "volts" ? msg("unit.v") : m.unit;
  const s = (key: string) => data?.series[key];
  const stepMin = data ? Math.round(data.bucketSeconds / 60) : 15;
  const summary = data && summarizeTrends(data.series);
  function intervalDetail(time: number) {
    if (!data || days !== 1) return;
    const from = hhmm(Math.max(time, data.from));
    const to = hhmm(Math.min(time + data.bucketSeconds, data.to));
    return <span className="kv-interval">{from === to ? from : `${from}–${to}`}</span>;
  }
  const traces: TrendTrace[] =
    m.id === "grid"
      ? GRID_PHASES.map((phase) => ({
          phase,
          points: s(voltageKey(phase))?.points ?? [],
          hidden: !visiblePhases.includes(phase),
        }))
      : [{ points: s(m.key)?.points ?? [] }];

  function togglePhase(phase: GridPhase) {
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
            {GRID_PHASES.map((phase) => (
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
                  stepMin >= 60 ? msg("trend.hours", { value: stepMin / 60 }) : msg("trend.minutes", { value: stepMin })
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
                v: summary.lowCharge ? k0.format(summary.lowCharge.value) : "—",
                unit: "%",
                detail: summary.lowCharge ? intervalDetail(summary.lowCharge.time) : undefined,
              },
              {
                k: msg("trend.minGrid"),
                v: summary.gridMin ? k1.format(summary.gridMin.value) : "—",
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
                v: summary.maxInverterTemp ? k0.format(summary.maxInverterTemp.value) : "—",
                unit: "°C",
              },
              {
                k: msg("trend.maxBatteryTemp"),
                v: summary.maxBatteryTemp ? k0.format(summary.maxBatteryTemp.value) : "—",
                unit: "°C",
              },
            ]}
          />
        </Card>
      )}
    </>
  );
}
