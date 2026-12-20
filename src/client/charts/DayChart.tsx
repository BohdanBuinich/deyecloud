import { useI18n } from "../i18n/Locale";
/* One day: charge (%) on top, hourly use by source below, on one time axis. Time
   without mains is shaded, missing data hatched, the future greyed, "now" marked. */
import { useId } from "preact/hooks";
import type { DayModel, Sample } from "../../shared/power";
import { hhmm } from "../domain/format";
import { useWidth } from "../ui/hooks";
import { Empty } from "../ui/States";
import { DataTable, EnergyReadout, Legend, SocPill } from "./parts";
import { ScrubChart, StackedBar, niceAxis, type Slot } from "./ScrubChart";

const pad2 = (n: number) => String(n).padStart(2, "0");
const GAP_S = 15 * 60; // samples further apart than this break the charge line

export function DayChart({ model, samples, slots: { starts, hours, end }, now }: { model: DayModel; samples: Sample[]; slots: { starts: number[]; hours: number[]; end: number }; now: number }) {
  const { t: msg, format: { kwh, axisN } } = useI18n();
  const uid = useId().replace(/:/g, "");
  const [box, width] = useWidth<HTMLDivElement>(340);

  /* Geometry: the plot is drawn at the container's real width. */
  const w = Math.max(280, width), roomy = w >= 560;
  const n = starts.length, x0 = 30, x1 = w - 4, slot = (x1 - x0) / n;
  const socTop = 26, socH = roomy ? 76 : 48;
  const useTop = socTop + socH + 36, base = useTop + (roomy ? 132 : 76);
  const h = base + 24;
  const plots = [[socTop, socTop + socH], [useTop, base]] as [number, number][];

  const x = (t: number) => {
    if (t <= starts[0]) return x0;
    if (t >= end) return x1;
    let i = 0;
    while (i < n - 1 && starts[i + 1] <= t) i++;
    return x0 + (i + (t - starts[i]) / ((starts[i + 1] ?? end) - starts[i])) * slot;
  };
  const ySoc = (s: number) => socTop + (1 - s / 100) * socH;
  const past = model.hours.filter((o) => !o.future && o.state !== "none");
  const { max: maxE } = niceAxis(Math.max(0.5, ...past.map((o) => o.grid + o.batt)));
  const yUse = (v: number) => base - (v / maxE) * (base - useTop);
  const nowX = now < end ? x(now) : null;

  /* Charge line and area, broken where samples are missing. */
  const runs: Sample[][] = [];
  for (const s of samples) {
    if (s.soc == null || s.ts < starts[0] || s.ts >= end) continue;
    const r = runs[runs.length - 1];
    if (r && s.ts - r[r.length - 1].ts <= GAP_S) r.push(s); else runs.push([s]);
  }
  const pts = (r: Sample[]) => r.map((s) => `${x(s.ts).toFixed(1)} ${ySoc(s.soc!).toFixed(1)}`).join("L");
  const line = runs.map((r) => `M${pts(r)}`).join(" ");
  const area = runs.filter((r) => r.length > 1).map((r) => `M${x(r[0].ts).toFixed(1)} ${ySoc(0)}L${pts(r)}L${x(r[r.length - 1].ts).toFixed(1)} ${ySoc(0)}Z`).join(" ");

  /* Slots: one per hour up to now. */
  const range = (i: number) => {
    const o = model.hours[i];
    return `${hhmm(o.from)}–${o.to > now ? hhmm(now) : o.to >= end ? "24:00" : hhmm(o.to)}`;
  };
  const slots: (Slot | null)[] = model.hours.map((o) => o.future ? null : {
    text: `${range(o.h)}: ${o.state === "none" ? msg("chart.noDataLower") : msg("day.readoutA11y", { total: kwh(o.grid + o.batt), grid: kwh(o.grid), battery: kwh(o.batt) })}${o.socB != null ? msg("day.chargeA11y", { charge: Math.round(o.socB) }) : ""}.`,
    dotY: o.socB != null ? ySoc(o.socB) : null,
  });
  const lastIdx = slots.reduce((a, s, i) => (s ? i : a), -1);
  // Default to the last full hour; the running hour only once it is half done.
  const running = lastIdx >= 0 && model.hours[lastIdx].to > now;
  const initial = running && lastIdx > 0 && now - model.hours[lastIdx].from < 1800 ? lastIdx - 1 : lastIdx;
  const ticks = roomy ? [0, 3, 6, 9, 12, 15, 18, 21] : [0, 6, 12, 18];
  const bw = slot * 0.62;

  if (lastIdx < 0) return <div ref={box}><Empty>{msg("day.noData")}</Empty></div>;
  return (
    <div ref={box} className="chart-box">
      <ScrubChart
        slots={slots} initial={initial} geo={{ w, h, x0, slot, cursor: plots }}
        label={msg("day.chartA11y")}
        readout={(i) => {
          const o = model.hours[i];
          return <EnergyReadout title={range(i) + (o.to > now ? msg("day.currentHour") : "")} aside={<SocPill from={o.socA} to={o.socB} />} grid={o.grid} batt={o.batt} none={o.state === "none"} fmt={kwh} />;
        }}
      >
        {(sel) => (
          <>
            <defs>
              <pattern id={`hatch-${uid}`} width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                <line x1="0" y1="0" x2="0" y2="5" className="hatch" />
              </pattern>
            </defs>
            {nowX != null && [[socTop, socH], [useTop, base - useTop]].map(([y, hh]) => <rect key={y} className="future" x={nowX} y={y} width={x1 - nowX} height={hh} />)}
            {model.spans.filter((s) => s.on !== true).flatMap((s, k) => [[socTop, socH], [useTop, base - useTop]].map(([y, hh], j) => (
              <rect key={`${k}-${j}`} className={s.on === false ? "band-off" : "band-none"} x={x(s.from)} y={y} width={Math.max(x(s.to) - x(s.from), 1.5)} height={hh}
                fill={s.on === false ? undefined : `url(#hatch-${uid})`} />
            )))}
            <text className="plot-title" x={0} y={12}>{msg("chart.chargeAxis")}</text>
            <text className="plot-title" x={0} y={useTop - 12}>{msg("chart.usageAxis")}</text>
            {[[ySoc(100), "100"], [ySoc(0), "0"], [yUse(maxE), axisN.format(maxE)], [base, "0"]].map(([y, t], k) => (
              <g key={k}>
                <line className={`grid-line${t === "0" ? " is-base" : ""}`} x1={x0} x2={x1} y1={y} y2={y} />
                <text className="axis" x={x0 - 6} y={Number(y) + 3.5} text-anchor="end">{t}</text>
              </g>
            ))}
            {ticks.filter((hr) => hours.includes(hr)).map((hr) => <text key={hr} className="axis" x={x(starts[hours.indexOf(hr)])} y={base + 17} text-anchor={hr === 0 ? "start" : "middle"}>{pad2(hr)}:00</text>)}
            <text className="axis" x={x1} y={base + 17} text-anchor="end">24:00</text>
            {area && <path className="soc-area" d={area} />}
            {line && <path className="soc-line" d={line} />}
            {past.map((o) => (
              <g key={o.h} className={`bar-group${o.h === sel ? " is-sel" : ""}`}>
                <StackedBar x={x0 + o.h * slot + (slot - bw) / 2} w={bw} base={base} scale={yUse} grid={o.grid} batt={o.batt} />
              </g>
            ))}
            {nowX != null && plots.map(([y1, y2]) => <line key={y1} className="now-line" x1={nowX} x2={nowX} y1={y1} y2={y2} />)}
          </>
        )}
      </ScrubChart>
      <Legend items={[["ok", msg("chart.grid")], ["batt", msg("chart.battery")], ["off", msg("chart.outage")], ["line", msg("chart.charge")]]} />
      <DataTable summary={msg("day.table")} head={[msg("day.hour"), msg("day.gridEnergy"), msg("day.batteryEnergy"), msg("common.charge")]}
        rows={model.hours.filter((o) => !o.future).map((o) => [hhmm(o.from), o.state === "none" ? "—" : kwh(o.grid), o.state === "none" ? "—" : kwh(o.batt), o.socB != null ? `${Math.round(o.socB)}%` : "—"])} />
    </div>
  );
}
