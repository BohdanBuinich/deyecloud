import { useI18n } from "../../i18n/Locale";
/* Choose a metric and time range. Grid voltage compares three phases. */
import { useState } from "preact/hooks";
import { getDeviceHistory, type TrendSeries } from "../../api/endpoints";
import { hhmm } from "../../domain/format";
import type { Phase } from "../../domain/inverter";
import type { MessageId } from "../../i18n/catalog";
import { PhaseMark, TrendChart, type TrendTrace } from "../../charts/TrendChart";
import { Card } from "../../ui/Card";
import { Segmented } from "../../ui/Controls";
import { useLoad } from "../../ui/hooks";
import { KeyValues } from "../../ui/Measure";
import { Empty, Failed, Skeleton } from "../../ui/States";
import { GRID_ON_V } from "../../../shared/power";

type Metric = {
  chip: MessageId; wide?: MessageId; name: MessageId; unit: "volts" | "%" | "°C";
  range?: [number, number]; offBelow?: number; decimals?: 1;
} & ({ id: "grid"; key?: never } | { id: "soc" | "bv" | "temp"; key: string });
const PHASES = ["L1", "L2", "L3"] as const;
const voltageKey = (phase: Phase["name"]) => `GridVoltage${phase}`;
const METRICS: Metric[] = [
  { id: "soc", key: "SOC", chip: "common.charge", name: "trend.batteryCharge", unit: "%", range: [0, 100] },
  { id: "grid", chip: "common.grid", name: "trend.gridVoltage", unit: "volts", range: [0, 260], offBelow: GRID_ON_V, decimals: 1 },
  { id: "bv", key: "BatteryVoltage", chip: "common.battery", name: "trend.batteryVoltage", unit: "volts", decimals: 1 },
  { id: "temp", key: "AC Temperature", chip: "trend.tempShort", wide: "common.temperature", name: "trend.inverterTemp", unit: "°C" },
];
const KEYS = [...METRICS.flatMap((m) => m.key ? [m.key] : PHASES.map(voltageKey)), "Temperature- Battery"];
const RANGES = [[1, "trend.lastDay"], [7, "trend.lastWeek"], [30, "trend.lastMonth"]] as const;

/** The lowest or highest bucket of a series, optionally ignoring values below `floor`. */
function extreme(s: TrendSeries | undefined, kind: "min" | "max", floor = -Infinity) {
  const ps = (s?.points ?? []).filter((p) => p[kind] >= floor);
  return ps.length ? ps.reduce((a, b) => (kind === "min" ? (b.min < a.min ? b : a) : b.max > a.max ? b : a)) : null;
}

export function TrendsTab({ sn }: { sn: string }) {
  const { t: msg, format: { k0, k1 } } = useI18n();
  const [days, setDays] = useState<number>(1);
  const [id, setId] = useState<Metric["id"]>("soc");
  const [visiblePhases, setVisiblePhases] = useState<readonly Phase["name"][]>(PHASES);
  const { data, error, reload } = useLoad(() => getDeviceHistory(sn, days, KEYS), `trend:${sn}:${days}`, days === 1 ? 10 * 60_000 : 0);
  const m = METRICS.find((x) => x.id === id)!;
  const name = msg(m.name), unit = m.unit === "volts" ? msg("unit.v") : m.unit;
  const s = (key: string) => data?.series[key];
  const stepMin = data ? Math.round(data.bucketSeconds / 60) : 15;
  const lowSoc = extreme(s("SOC"), "min"), tInv = extreme(s("AC Temperature"), "max"), tBat = extreme(s("Temperature- Battery"), "max");
  const gridMin = PHASES.flatMap((phase) => {
    const point = extreme(s(voltageKey(phase)), "min", GRID_ON_V);
    return point ? [{ ...point, phase }] : [];
  }).sort((a, b) => a.min - b.min)[0];
  const at = (t: number) => (days === 1 ? ` · ${hhmm(t)}` : "");
  const traces: TrendTrace[] = m.id === "grid"
    ? PHASES.map((phase) => ({ phase, points: s(voltageKey(phase))?.points ?? [], hidden: !visiblePhases.includes(phase) }))
    : [{ points: s(m.key)?.points ?? [] }];

  function togglePhase(phase: Phase["name"]) {
    setVisiblePhases((shown) => shown.includes(phase) ? shown.filter((entry) => entry !== phase) : [...shown, phase]);
  }

  return (
    <>
      <Card className="span-all" title={name}>
        <div className="chart-controls">
          <Segmented label={msg("trend.metric")} options={METRICS.map((x) => [x.id, x.wide ? <><span className="label-wide">{msg(x.wide)}</span><span className="label-narrow">{msg(x.chip)}</span></> : msg(x.chip)] as const)} value={id} onChange={setId} className="is-quiet" />
          <Segmented label={msg("common.period")} options={RANGES.map(([days, label]) => [days, msg(label)] as const)} value={days} onChange={setDays} className="is-quiet" />
        </div>
        {m.id === "grid" && (
          <div className="trend-phase-controls" role="group" aria-label={msg("trend.phaseFilter")}>
            {PHASES.map((phase) => (
              <button key={phase} type="button" aria-pressed={visiblePhases.includes(phase)} onClick={() => togglePhase(phase)}>
                <PhaseMark phase={phase} />{phase}
              </button>
            ))}
          </div>
        )}
        {!data ? (error ? <Failed retry={reload} /> : <Skeleton height={260} />) : (
          m.id === "grid" && !visiblePhases.length ? <Empty>{msg("trend.selectPhase")}</Empty>
            : <TrendChart name={name} unit={unit} timeWindow={data} traces={traces}
                fmt={(v) => (m.decimals ? k1 : k0).format(v)} days={days} range={m.range} offBelow={m.offBelow}
                interval={stepMin >= 60 ? msg("trend.hours", { value: stepMin / 60 }) : msg("trend.minutes", { value: stepMin })} />
        )}
      </Card>
      {data && (
        <Card title={msg("trend.summary", { period: msg(RANGES.find(([d]) => d === days)![1]) })} className="span-all">
          <KeyValues rows={[
            { k: msg("battery.lowestCharge"), v: lowSoc ? `${k0.format(lowSoc.min)}%${at(lowSoc.t)}` : "—" },
            { k: msg("trend.minGrid"), v: gridMin ? msg("trend.gridMinValue", { phase: gridMin.phase, value: k1.format(gridMin.min), time: at(gridMin.t) }) : "—" },
            { k: msg("trend.maxInverterTemp"), v: tInv ? k0.format(tInv.max) : "—", unit: "°C" },
            { k: msg("trend.maxBatteryTemp"), v: tBat ? k0.format(tBat.max) : "—", unit: "°C" },
          ]} />
        </Card>
      )}
    </>
  );
}
