import { useI18n } from "../../i18n/Locale";
/* Інвертор → Тренди: one measure at a time over 24 h / 7 / 30 days. */
import { useState } from "preact/hooks";
import { getDeviceHistory, type TrendSeries } from "../../api/endpoints";
import { hhmm } from "../../domain/format";
import { trendTimeline } from "../../domain/trends";
import type { MessageId } from "../../i18n/catalog";
import { TrendChart } from "../../charts/TrendChart";
import { Card } from "../../ui/Card";
import { Segmented } from "../../ui/Controls";
import { useLoad } from "../../ui/hooks";
import { KeyValues } from "../../ui/Measure";
import { Failed, Skeleton } from "../../ui/States";
import { GRID_ON_V } from "../../../shared/power";

interface Metric { id: string; key: string; chip: MessageId; wide?: MessageId; name: MessageId; unit: "volts" | "%" | "°C"; range?: [number, number]; offBelow?: number; decimals?: 1 }
const METRICS: Metric[] = [
  { id: "soc", key: "SOC", chip: "common.charge", name: "trend.batteryCharge", unit: "%", range: [0, 100] },
  { id: "grid", key: "GridVoltageL1", chip: "common.grid", name: "trend.gridVoltage", unit: "volts", range: [0, 260], offBelow: GRID_ON_V },
  { id: "bv", key: "BatteryVoltage", chip: "common.battery", name: "trend.batteryVoltage", unit: "volts", decimals: 1 },
  { id: "temp", key: "AC Temperature", chip: "trend.tempShort", wide: "common.temperature", name: "trend.inverterTemp", unit: "°C" },
];
const KEYS = [...METRICS.map((m) => m.key), "Temperature- Battery"];
const RANGES = [[1, "trend.lastDay"], [7, "trend.lastWeek"], [30, "trend.lastMonth"]] as const;

/** The lowest or highest bucket of a series, optionally ignoring values below `floor`. */
function extreme(s: TrendSeries | undefined, kind: "min" | "max", floor = -Infinity) {
  const ps = (s?.points ?? []).filter((p) => p[kind] >= floor);
  return ps.length ? ps.reduce((a, b) => (kind === "min" ? (b.min < a.min ? b : a) : b.max > a.max ? b : a)) : null;
}

export function TrendsTab({ sn }: { sn: string }) {
  const { t: msg, format: { k0, k1 } } = useI18n();
  const [days, setDays] = useState<number>(1);
  const [id, setId] = useState("soc");
  const { data, error, reload } = useLoad(() => getDeviceHistory(sn, days, KEYS), `trend:${sn}:${days}`, days === 1 ? 10 * 60_000 : 0);
  const m = METRICS.find((x) => x.id === id)!;
  const name = msg(m.name), unit = m.unit === "volts" ? msg("unit.v") : m.unit;
  const s = (key: string) => data?.series[key];
  const stepMin = data ? Math.round(data.bucketSeconds / 60) : 15;
  const lowSoc = extreme(s("SOC"), "min"), tInv = extreme(s("AC Temperature"), "max"), tBat = extreme(s("Temperature- Battery"), "max"), gMin = extreme(s("GridVoltageL1"), "min", GRID_ON_V);
  const at = (t: number) => (days === 1 ? ` · ${hhmm(t)}` : "");

  return (
    <>
      <Card className="span-all" title={name}>
        <div className="chart-controls">
          <Segmented label={msg("trend.metric")} options={METRICS.map((x) => [x.id, x.wide ? <><span className="label-wide">{msg(x.wide)}</span><span className="label-narrow">{msg(x.chip)}</span></> : msg(x.chip)] as const)} value={id} onChange={setId} className="is-quiet" />
          <Segmented label={msg("common.period")} options={RANGES.map(([days, label]) => [days, msg(label)] as const)} value={days} onChange={setDays} className="is-quiet" />
        </div>
        {!data ? (error ? <Failed retry={reload} /> : <Skeleton height={260} />) : (
          <>
            <TrendChart name={name} unit={unit} timeline={trendTimeline(data, s(m.key)?.points ?? [])}
              fmt={(v) => (m.decimals ? k1 : k0).format(v)} days={days} range={m.range} offBelow={m.offBelow}
              interval={stepMin >= 60 ? msg("trend.hours", { value: stepMin / 60 }) : msg("trend.minutes", { value: stepMin })} />
          </>
        )}
      </Card>
      {data && (
        <Card title={msg("trend.summary", { period: msg(RANGES.find(([d]) => d === days)![1]) })} className="span-all">
          <KeyValues rows={[
            { k: msg("battery.lowestCharge"), v: lowSoc ? `${k0.format(lowSoc.min)}%${at(lowSoc.t)}` : "—" },
            { k: msg("trend.minGrid"), v: gMin ? msg("trend.gridMinValue", { value: k0.format(gMin.min), time: at(gMin.t) }) : "—" },
            { k: msg("trend.maxInverterTemp"), v: tInv ? k0.format(tInv.max) : "—", unit: "°C" },
            { k: msg("trend.maxBatteryTemp"), v: tBat ? k0.format(tBat.max) : "—", unit: "°C" },
          ]} />
        </Card>
      )}
    </>
  );
}
