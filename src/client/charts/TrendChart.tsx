/* One inverter metric on a time axis. An unreported bucket stays empty. */
import { useId } from "preact/hooks";
import { dayOf, hhmm } from "../domain/format";
import type { trendTimeline } from "../domain/trends";
import { useI18n } from "../i18n/Locale";
import { useWidth } from "../ui/hooks";
import { Pill } from "../ui/Measure";
import { Empty } from "../ui/States";
import { Legend } from "./parts";
import { ScrubChart, niceAxis } from "./ScrubChart";

export function TrendChart({ name, unit, timeline, fmt, days, range, offBelow, interval }: {
  name: string; unit: string; timeline: ReturnType<typeof trendTimeline>; fmt: (v: number) => string; days: number;
  range?: [number, number];
  offBelow?: number;
  interval: string;
}) {
  const { t: msg, format: { axisN, dayShort, whenText } } = useI18n();
  const [box, width] = useWidth<HTMLDivElement>(320);
  const gapId = useId();
  const values = timeline.flatMap(({ value }) => value == null ? [] : [value]);
  if (!values.length) return <div ref={box}><Empty>{msg("trend.noData")}</Empty></div>;

  const w = Math.max(280, width), roomy = w >= 560;
  const n = timeline.length, x0 = 38, x1 = w - 4, slot = (x1 - x0) / n;
  const top = 10, base = top + (roomy ? 190 : 118), h = base + 24;

  const lowest = Math.min(...values), highest = Math.max(...values);
  let lo: number, hi: number;
  if (range) {
    lo = Math.min(range[0], lowest);
    hi = Math.max(range[1], highest);
  } else {
    const pad = (highest - lowest) * 0.15 || 1;
    const { step } = niceAxis(highest - lowest + 2 * pad);
    lo = Math.floor((lowest - pad) / step) * step;
    hi = Math.ceil((highest + pad) / step) * step;
    if (lowest >= 0) lo = Math.max(0, lo);
  }

  const x = (i: number) => x0 + (i + 0.5) * slot;
  const y = (v: number) => top + (1 - (v - lo) / (hi - lo || 1)) * (base - top);
  const gaps: { start: number; end: number }[] = [];
  const isolated: { index: number; value: number }[] = [];
  const commands: string[] = [];
  const slots = timeline.map(({ time, value }, i) => {
    const when = whenText(time);
    if (value == null) {
      const lastGap = gaps.at(-1);
      if (lastGap?.end === i) lastGap.end++;
      else gaps.push({ start: i, end: i + 1 });
      return { text: `${when}: ${msg("trend.noReading")}.` };
    }

    const connects = timeline[i - 1]?.value != null;
    if (!connects && timeline[i + 1]?.value == null) isolated.push({ index: i, value });
    else commands.push(`${connects ? "L" : "M"}${x(i).toFixed(1)} ${y(value).toFixed(1)}`);
    return { text: `${when}: ${fmt(value)} ${unit}.`, dotY: y(value) };
  });

  const latest = timeline.findLastIndex(({ value }) => value != null);
  const divisions = roomy ? 6 : 3;
  const ticks = [...new Set(Array.from({ length: divisions + 1 }, (_, k) => Math.round((n - 1) * k / divisions)))];

  return (
    <div ref={box} className="chart-box">
      <ScrubChart
        slots={slots} initial={latest} geo={{ w, h, x0, slot, cursor: [[top, base]] }}
        label={msg("trend.chartA11y", { metric: name })}
        readout={(i) => {
          const { time, value } = timeline[i];
          const belowLimit = value != null && offBelow != null && value < offBelow;
          const badge = belowLimit ? <Pill icon="pylonOff" tone="batt">{msg("trend.noVoltage")}</Pill>
            : i === latest ? <Pill>{msg("trend.latest")}</Pill> : null;
          return (
            <div className="trend-readout">
              <div className="readout-top">
                <time className="readout-title num" dateTime={new Date(time * 1000).toISOString()}>{whenText(time)}</time>
                {badge}
              </div>
              <p className="readout-value">
                {value == null ? <span className="readout-none">{msg("trend.noReading")}</span>
                  : <span className="value num">{fmt(value)}<small>{"\u00a0"}{unit}</small></span>}
              </p>
            </div>
          );
        }}
      >
        {() => (
          <>
            {gaps.length > 0 && (
              <>
                <defs>
                  <pattern id={gapId} width="6" height="6" patternUnits="userSpaceOnUse">
                    <path className="trend-hatch" d="M-1 1l2-2M0 6l6-6m-1 7l2-2" />
                  </pattern>
                </defs>
                {gaps.map(({ start, end }) => <rect key={start} className="trend-gap" fill={`url(#${gapId})`}
                  x={x0 + start * slot} y={top} width={(end - start) * slot} height={base - top} />)}
              </>
            )}
            {[lo, (lo + hi) / 2, hi].map((value, i) => (
              <g key={i}>
                <line className={i ? "grid-line" : "grid-line is-base"} x1={x0} x2={x1} y1={y(value)} y2={y(value)} />
                <text className="axis" x={x0 - 6} y={y(value) + 3.5} text-anchor="end">{axisN.format(value)}</text>
              </g>
            ))}
            {offBelow != null && offBelow > lo && <line className="limit-line" x1={x0} x2={x1} y1={y(offBelow)} y2={y(offBelow)} />}
            <path className="trend-line" d={commands.join("")} />
            {isolated.map(({ index, value }) => <circle key={index} className="trend-point" cx={x(index)} cy={y(value)} r="2.5" />)}
            {ticks.map((i, k) => (
              <text key={i} className="axis" x={x(i)} y={base + 17} text-anchor={k === 0 ? "start" : k === ticks.length - 1 ? "end" : "middle"}>
                {days === 1 ? hhmm(timeline[i].time) : dayShort(dayOf(timeline[i].time))}
              </text>
            ))}
          </>
        )}
      </ScrubChart>
      <Legend items={gaps.length ? [["missing", msg("trend.noReading")]] : []} unit={msg("trend.bucketAverage", { interval })} />
    </div>
  );
}
