/* Inverter readings share a time axis. Each trace breaks where its readings are missing. */
import type { ComponentChildren } from "preact";
import { useId } from "preact/hooks";
import type { TrendSeries } from "../../shared/contract";
import { dayOf, hhmm } from "../domain/format";
import { GRID_PHASES, trendTimeline, type GridPhase, type TrendWindow } from "../domain/trends";
import { useI18n } from "../i18n/useI18n";
import { Pill } from "../ui/Measure";
import { Empty } from "../ui/States";
import { Legend } from "./parts";
import { LABELS_H, TimeLabel, usePlot, ValueLine } from "./plot";
import { valueRange } from "./scale";
import { ScrubChart } from "./ScrubChart";

export interface TrendTrace {
  points: TrendSeries["points"];
  phase?: GridPhase;
  hidden?: boolean;
}

export function PhaseMark({ phase }: { phase: GridPhase }) {
  return (
    <svg className="phase-mark" data-phase={phase} viewBox="0 0 24 12" aria-hidden="true">
      <path d="M1 6h22" />
    </svg>
  );
}

function plotTrace(values: (number | null)[], x: (i: number) => number, y: (value: number) => number) {
  const commands: string[] = [];
  const isolated: { i: number; value: number }[] = [];
  values.forEach((value, i) => {
    if (value == null) return;
    const connects = values[i - 1] != null;
    if (!connects && values[i + 1] == null) isolated.push({ i, value });
    else commands.push(`${connects ? "L" : "M"}${x(i).toFixed(1)} ${y(value).toFixed(1)}`);
  });
  return { path: commands.join(""), isolated };
}

/** The selected interval: one large value, or one per phase. */
function TrendReadout({
  when,
  time,
  unit,
  fmt,
  multi,
  readings,
  badge,
}: {
  when: string;
  time: number;
  unit: string;
  fmt: (v: number) => string;
  multi: boolean;
  readings: { phase?: GridPhase; value: number | null }[];
  badge: ComponentChildren;
}) {
  const { t: msg } = useI18n();
  const single = readings.at(0)?.value ?? null;
  return (
    <div className="trend-readout">
      <div className="readout-top">
        <time className="readout-title num" dateTime={new Date(time * 1000).toISOString()}>
          {when}
        </time>
        {badge}
      </div>
      {multi ? (
        <dl className="trend-phase-readings">
          {readings.map(({ phase, value }) => (
            <div key={phase} data-phase={phase}>
              <dt>{phase}</dt>
              <dd className="num">
                {value == null ? (
                  "—"
                ) : (
                  <>
                    {fmt(value)}
                    <small> {unit}</small>
                  </>
                )}
              </dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="readout-value">
          {single == null ? (
            <span className="readout-none">{msg("trend.noReading")}</span>
          ) : (
            <span className="value num">
              {fmt(single)}
              <small>
                {"\u00a0"}
                {unit}
              </small>
            </span>
          )}
        </p>
      )}
    </div>
  );
}

export function TrendChart({
  name,
  unit,
  timeWindow,
  now,
  traces,
  fmt,
  days,
  range,
  offBelow,
  interval,
}: {
  name: string;
  unit: string;
  timeWindow: TrendWindow;
  now: number;
  traces: TrendTrace[];
  fmt: (v: number) => string;
  days: number;
  range?: [number, number];
  offBelow?: number;
  interval: string;
}) {
  const {
    t: msg,
    format: { axisN, dayShort, whenText },
  } = useI18n();
  const when = (time: number) => whenText(time, dayOf(now));
  const plot = usePlot(38);
  const { box, w, x0, x1, roomy } = plot;
  const gapId = useId();
  const timeline = trendTimeline(
    timeWindow,
    traces.map((trace) => trace.points),
  );
  const shown = traces.flatMap((trace, index) => (trace.hidden ? [] : [{ ...trace, index }]));
  const hasReading = (values: (number | null)[]) => shown.some(({ index }) => values[index] != null);
  const latest = timeline.findLastIndex(({ values }) => hasReading(values));
  if (latest < 0)
    return (
      <div ref={box}>
        <Empty>{msg("trend.noData")}</Empty>
      </div>
    );

  const multi = traces.some((trace) => trace.phase != null);
  const n = timeline.length,
    slot = (x1 - x0) / n;
  const top = 10,
    base = top + (roomy ? 190 : 118),
    h = base + LABELS_H;

  // Use all phases for the scale so hiding a trace leaves the others in place.
  const [lo, hi] = valueRange(
    timeline.flatMap((bucket) => bucket.values.filter((value) => value != null)),
    range,
  );

  const x = (i: number) => x0 + (i + 0.5) * slot;
  const y = (v: number) => top + (1 - (v - lo) / (hi - lo || 1)) * (base - top);
  const plots = shown.map((trace) => ({
    ...trace,
    ...plotTrace(
      timeline.map((bucket) => bucket.values[trace.index]),
      x,
      y,
    ),
  }));
  const gaps: { start: number; end: number }[] = [];
  const slots = timeline.map(({ time, values }, i) => {
    if (!hasReading(values)) {
      const lastGap = gaps.at(-1);
      if (lastGap?.end === i) lastGap.end++;
      else gaps.push({ start: i, end: i + 1 });
    }
    const readings = shown.map(({ index, phase }) => {
      const value = values[index];
      const reading = value == null ? msg("trend.noReading") : `${fmt(value)} ${unit}`;
      return phase ? `${phase}: ${reading}` : reading;
    });
    const belowGrid =
      offBelow != null &&
      values.length === GRID_PHASES.length &&
      values.every((value) => value != null && value < offBelow)
        ? msg("trend.allPhasesBelow", { threshold: axisN.format(offBelow), unit })
        : undefined;
    if (belowGrid) readings.push(belowGrid);
    return {
      time,
      text: `${when(time)}. ${readings.join(". ")}.`,
      belowGrid,
      dotY: !multi && values[0] != null ? y(values[0]) : null,
    };
  });

  const divisions = roomy ? 6 : 3;
  const ticks = [...new Set(Array.from({ length: divisions + 1 }, (_, k) => Math.round(((n - 1) * k) / divisions)))];

  return (
    <div ref={box} className="chart-box">
      <ScrubChart
        slots={slots}
        initial={latest}
        geo={{ w, h, x0, slot, cursor: [[top, base]] }}
        label={msg("trend.chartA11y", { metric: name })}
        markers={
          multi
            ? (i) =>
                shown.flatMap(({ index, phase }) => {
                  const value = timeline[i].values[index];
                  return value == null
                    ? []
                    : [<circle key={phase} data-phase={phase} className="trend-marker" cy={y(value)} r="3.5" />];
                })
            : undefined
        }
        readout={(i) => {
          const { time, values } = timeline[i];
          const { belowGrid } = slots[i];
          return (
            <TrendReadout
              when={when(time)}
              time={time}
              unit={unit}
              fmt={fmt}
              multi={multi}
              readings={shown.map(({ index, phase }) => ({ phase, value: values[index] }))}
              badge={
                belowGrid ? (
                  <Pill icon="pylonOff" tone="batt">
                    {belowGrid}
                  </Pill>
                ) : (
                  i === latest && <Pill>{msg("trend.latestInterval")}</Pill>
                )
              }
            />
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
                {gaps.map(({ start, end }) => (
                  <rect
                    key={start}
                    className="trend-gap"
                    fill={`url(#${gapId})`}
                    x={x0 + start * slot}
                    y={top}
                    width={(end - start) * slot}
                    height={base - top}
                  />
                ))}
              </>
            )}
            {[lo, (lo + hi) / 2, hi].map((value, i) => (
              <ValueLine key={i} plot={plot} y={y(value)} base={!i}>
                {axisN.format(value)}
              </ValueLine>
            ))}
            {offBelow != null && offBelow > lo && (
              <line className="limit-line" x1={x0} x2={x1} y1={y(offBelow)} y2={y(offBelow)} />
            )}
            {plots.map(({ phase, path, isolated }) => (
              <g key={phase ?? "metric"} data-phase={phase}>
                {path && <path className="trend-line" d={path} />}
                {isolated.map(({ i, value }) => (
                  <circle key={i} className="trend-point" cx={x(i)} cy={y(value)} r="2.5" />
                ))}
              </g>
            ))}
            {ticks.map((i, k) => (
              <TimeLabel
                key={i}
                x={x(i)}
                base={base}
                anchor={k === 0 ? "start" : k === ticks.length - 1 ? "end" : "middle"}
              >
                {days === 1 ? hhmm(timeline[i].time) : dayShort(dayOf(timeline[i].time))}
              </TimeLabel>
            ))}
          </>
        )}
      </ScrubChart>
      <Legend
        items={gaps.length ? [["missing", msg("trend.noReading")]] : []}
        unit={msg("trend.bucketAverage", { interval })}
      />
    </div>
  );
}
