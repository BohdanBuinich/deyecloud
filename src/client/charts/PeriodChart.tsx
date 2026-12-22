/* A month (a bar per day) or a year (a bar per month): use by source with the
   average as a line. The readout has the same shape as the day chart's. */
import type { PeriodItem } from "../domain/period";
import { useI18n } from "../i18n/useI18n";
import { Empty } from "../ui/States";
import { useWidth } from "../hooks/useWidth";
import { ScrubChart, StackedBar, niceAxis, type Slot } from "./ScrubChart";
import { DataTable, EnergyReadout, Legend, OutagePill } from "./parts";

function hasEnergy(o: PeriodItem | null): o is PeriodItem & { total: number } {
  return o?.total != null;
}

export function PeriodChart({ kind, items }: { kind: "month" | "year"; items: (PeriodItem | null)[] }) {
  const { t: msg, format: { monthShort, k0, k1, axisN } } = useI18n();
  const [box, width] = useWidth<HTMLDivElement>(340);
  const w = Math.max(280, width), roomy = w >= 560;
  const n = items.length, x0 = 38, x1 = w - 4, slot = (x1 - x0) / n;
  const top = 8, base = top + (roomy ? 200 : 128), h = base + 24;

  const real = items.filter(hasEnergy);
  const { max, step } = niceAxis(Math.max(1, ...real.map((o) => o.total)));
  const y = (v: number) => base - (v / max) * (base - top);
  const cx = (i: number) => x0 + (i + 0.5) * slot;
  const bw = Math.min(slot * 0.64, roomy ? 28 : 16);
  const avg = real.length ? real.reduce((s, o) => s + o.total, 0) / real.length : 0;

  // Labels that fit: every month or every other day when there is room.
  const ticks: [number, string][] = kind === "year"
    ? items.map((_, i): [number, string] => [i, monthShort(i + 1)]).filter(([i]) => roomy || i % 3 === 0 || i === 11)
    : items.map((_, i): [number, string] => [i, String(i + 1)]).filter(([i]) => (roomy ? i % 2 === 0 : i % 5 === 0) || i === n - 1);

  const slots: (Slot | null)[] = items.map((o) => hasEnergy(o) ? {
    text: msg("period.readoutA11y", { label: o.label, total: k0.format(o.total), battery: k0.format(o.batt), outage: o.outMin ? msg("period.outageA11y", { hours: k1.format(o.outMin / 60) }) : "" }),
  } : null);
  const initial = slots.reduce((a, o, i) => (o ? i : a), 0);

  if (!real.length) return <div ref={box}><Empty>{msg("period.noUsage")}</Empty></div>;
  return (
    <div ref={box} className="chart-box">
      <ScrubChart
        slots={slots} initial={initial} geo={{ w, h, x0, slot, cursor: [[top, base]] }}
        label={msg("period.chartA11y", { label: kind === "month" ? msg("period.dayOfMonth") : msg("period.monthOfYear") })}
        readout={(i) => {
          const o = items[i];
          if (!hasEnergy(o)) return null;
          return <EnergyReadout title={o.label + (o.current ? msg("common.inProgress") : "")} aside={<OutagePill min={o.outMin} />} grid={o.total - o.batt} batt={o.batt} fmt={(v) => k0.format(v)} />;
        }}
      >
        {(sel) => (
          <>
            {Array.from({ length: Math.round(max / step) + 1 }, (_, k) => k * step).map((v) => (
              <g key={v}>
                <line className={`grid-line${v ? "" : " is-base"}`} x1={x0} x2={x1} y1={y(v)} y2={y(v)} />
                <text className="axis" x={x0 - 6} y={y(v) + 3.5} text-anchor="end">{axisN.format(v)}</text>
              </g>
            ))}
            {items.map((o, i) => hasEnergy(o) && (
              <g key={i} className={`bar-group${i === sel ? " is-sel" : ""}`}>
                <StackedBar x={cx(i) - bw / 2} w={bw} base={base} scale={y} grid={o.total - o.batt} batt={o.batt} />
              </g>
            ))}
            <line className="avg-line" x1={x0} x2={x1} y1={y(avg)} y2={y(avg)} />
            <text className="avg-label" x={x1} y={y(avg) - 6} text-anchor="end">{msg("chart.averageShort")}{k0.format(avg)}</text>
            {ticks.map(([i, t]) => <text key={i} className="axis" x={cx(i)} y={base + 17} text-anchor="middle">{t}</text>)}
          </>
        )}
      </ScrubChart>
      <Legend items={[["ok", msg("chart.grid")], ["batt", msg("chart.battery")], ["avg", msg("chart.average")]]} unit={msg("period.axisUnit", { period: kind === "month" ? msg("period.perDay") : msg("period.perMonth") })} />
      <DataTable summary={msg("chart.table")} head={[kind === "month" ? msg("period.day") : msg("period.month"), msg("common.used"), msg("common.fromBattery"), msg("period.outageTable")]}
        rows={real.map((o) => [o.label, k0.format(o.total), k0.format(o.batt), o.outMin == null ? "—" : o.outMin ? k1.format(o.outMin / 60) : "0"])} />
    </div>
  );
}
