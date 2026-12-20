import { useI18n } from "../i18n/Locale";
/* One inverter measure over 24 h / 7 / 30 days, interactive like the other charts. */
import { dayOf, hhmm } from "../domain/format";
import { Icon } from "../ui/Icon";
import { useWidth } from "../ui/hooks";
import { Pill } from "../ui/Measure";
import { Empty } from "../ui/States";
import { ScrubChart, niceAxis } from "./ScrubChart";

export interface TrendPoint { t: number; v: number }

export function TrendChart({ name, unit, points, fmt, days, range, offBelow }: {
  name: string; unit: string; points: TrendPoint[]; fmt: (v: number) => string; days: number;
  range?: [number, number];   // a fixed scale (charge 0–100 %, mains 0–260 V)
  offBelow?: number;          // values below read as "no voltage"
}) {
  const { t: msg, format: { dayShort, whenText } } = useI18n();
  const [box, width] = useWidth<HTMLDivElement>(320);
  const w = Math.max(280, width), roomy = w >= 560;
  const n = points.length, x0 = 38, x1 = w - 4, slot = (x1 - x0) / Math.max(1, n);
  const top = 10, base = top + (roomy ? 190 : 118), h = base + 24;

  const vals = points.map((p) => p.v);
  const lowV = Math.min(...vals), highV = Math.max(...vals);
  let lo: number, hi: number;
  if (range) { [lo, hi] = [Math.min(range[0], lowV), Math.max(range[1], highV)]; }
  else {
    // Pad by 15 % and round to a nice step; never below zero for a measure that is never negative.
    const pad = (highV - lowV) * 0.15 || 1;
    const { step } = niceAxis(highV - lowV + 2 * pad);
    lo = Math.floor((lowV - pad) / step) * step;
    hi = Math.ceil((highV + pad) / step) * step;
    if (lowV >= 0) lo = Math.max(0, lo);
  }
  const x = (i: number) => x0 + (i + 0.5) * slot;
  const y = (v: number) => top + (1 - (v - lo) / (hi - lo || 1)) * (base - top);
  const tick = (t: number) => (days <= 1 ? hhmm(t) : dayShort(dayOf(t)));
  const typical = n > 1 ? points[1].t - points[0].t : 900;
  let path = "";
  points.forEach((p, i) => {
    const gap = i > 0 && p.t - points[i - 1].t > 3 * typical;
    path += `${i && !gap ? "L" : "M"}${x(i).toFixed(1)} ${y(p.v).toFixed(1)}`;
  });
  const minI = vals.indexOf(lowV), maxI = vals.indexOf(highV);
  const parts = roomy ? 6 : 3;
  const tickIdx = [...new Set(n > 1 ? Array.from({ length: parts + 1 }, (_, k) => Math.round(((n - 1) * k) / parts)) : [0])];

  if (!n) return <div ref={box}><Empty>{msg("trend.noData")}</Empty></div>;
  return (
    <div ref={box} className="chart-box">
      <ScrubChart
        slots={points.map((p) => ({ text: `${whenText(p.t)}: ${name.toLowerCase()} ${fmt(p.v)} ${unit}.`, dotY: y(p.v) }))}
        initial={n - 1} geo={{ w, h, x0, slot, cursor: [[top, base]] }}
        label={msg("trend.chartA11y", { metric: name })}
        readout={(i) => {
          const p = points[i], off = offBelow != null && p.v < offBelow;
          const tag = off ? <Pill icon="pylonOff" tone="batt">{msg("trend.noVoltage")}</Pill> : i === minI ? <Pill>{msg("trend.minimum")}</Pill> : i === maxI ? <Pill>{msg("trend.maximum")}</Pill> : null;
          return (
            <>
              <div className="readout-top"><span className="readout-title num">{i === n - 1 ? <><Icon name="clock" />{msg("trend.latest")}{hhmm(p.t)}</> : whenText(p.t)}</span>{tag}</div>
              <p className="readout-value"><span className="value num">{fmt(p.v)}<small>{"\u00a0"}{unit}</small></span></p>
            </>
          );
        }}
      >
        {() => (
          <>
            {[lo, (lo + hi) / 2, hi].map((t, k) => (
              <g key={k}>
                <line className={`grid-line${k ? "" : " is-base"}`} x1={x0} x2={x1} y1={y(t)} y2={y(t)} />
                <text className="axis" x={x0 - 6} y={y(t) + 3.5} text-anchor="end">{fmt(t)}</text>
              </g>
            ))}
            {offBelow != null && offBelow > lo && <line className="limit-line" x1={x0} x2={x1} y1={y(offBelow)} y2={y(offBelow)} />}
            <path className="trend-line" d={path} />
            {tickIdx.map((i, k, a) => <text key={i} className="axis" x={x(i)} y={base + 17} text-anchor={k === 0 ? "start" : k === a.length - 1 ? "end" : "middle"}>{tick(points[i].t)}</text>)}
          </>
        )}
      </ScrubChart>
    </div>
  );
}
