/* A month (a bar per day) or a year (a bar per month): use by source with the
   average as a line. The readout has the same shape as the day chart's. */
import { HOUR_MIN } from "../../shared/durations";
import { used, type Energy } from "../domain/energy";
import { valueText } from "../domain/format";
import { averageTotal, type PeriodItem } from "../domain/period";
import { useI18n } from "../i18n/useI18n";
import { Empty } from "../ui/States";
import { DataTable, EnergyReadout, Legend, type LegendKey, OutagePill } from "./parts";
import { LABELS_H, TimeLabel, usePlot, ValueLine } from "./plot";
import { niceAxis } from "./scale";
import { ScrubChart, type Slot } from "./ScrubChart";
import { StackedBar } from "./StackedBar";

function hasEnergy(o: PeriodItem | null): o is PeriodItem & { energy: Energy } {
  return o?.energy != null;
}

export function PeriodChart({ kind, items }: { kind: "month" | "year"; items: (PeriodItem | null)[] }) {
  const {
    t: msg,
    format: { monthShort, k0, k1, axisN },
  } = useI18n();
  const plot = usePlot(38);
  const { box, w, x0, x1, roomy } = plot;
  const n = items.length,
    slot = (x1 - x0) / n;
  const top = 8,
    base = top + (roomy ? 200 : 128),
    h = base + LABELS_H;

  const real = items.filter(hasEnergy);
  const { max, step } = niceAxis(Math.max(1, ...real.map((o) => used(o.energy))));
  const y = (v: number) => base - (v / max) * (base - top);
  const cx = (i: number) => x0 + (i + 0.5) * slot;
  const bw = Math.min(slot * 0.64, roomy ? 28 : 16);
  const avg = averageTotal(items);

  // Labels that fit: every month or every other day when there is room.
  const ticks: [number, string][] =
    kind === "year"
      ? items.map((_, i): [number, string] => [i, monthShort(i + 1)]).filter(([i]) => roomy || i % 3 === 0 || i === 11)
      : items
          .map((_, i): [number, string] => [i, String(i + 1)])
          .filter(([i]) => (roomy ? i % 2 === 0 : i % 5 === 0) || i === n - 1);

  const slots: (Slot | null)[] = items.map((o) =>
    hasEnergy(o)
      ? {
          text: msg("period.readoutA11y", {
            label: o.label,
            total: k0.format(used(o.energy)),
            battery: k0.format(o.energy.batt),
            outage: o.outMin ? msg("period.outageA11y", { hours: k1.format(o.outMin / HOUR_MIN) }) : "",
          }),
        }
      : null,
  );
  const initial = slots.findLastIndex((s) => s != null);

  if (!real.length)
    return (
      <div ref={box}>
        <Empty>{msg("period.noUsage")}</Empty>
      </div>
    );
  return (
    <div ref={box} className="chart-box">
      <ScrubChart
        slots={slots}
        initial={initial}
        geo={{ w, h, x0, slot, cursor: [[top, base]] }}
        label={msg("period.chartA11y", {
          label: kind === "month" ? msg("period.dayOfMonth") : msg("period.monthOfYear"),
        })}
        readout={(i) => {
          const o = items[i];
          if (!hasEnergy(o)) return null;
          return (
            <EnergyReadout
              title={o.label + (o.current ? msg("common.inProgress") : "")}
              aside={<OutagePill min={o.outMin} />}
              energy={o.energy}
              fmt={(v) => k0.format(v)}
            />
          );
        }}
      >
        {(sel) => (
          <>
            {Array.from({ length: Math.round(max / step) + 1 }, (_, k) => k * step).map((v) => (
              <ValueLine key={v} plot={plot} y={y(v)} base={!v}>
                {axisN.format(v)}
              </ValueLine>
            ))}
            {items.map(
              (o, i) =>
                hasEnergy(o) && (
                  <StackedBar
                    key={i}
                    x={cx(i) - bw / 2}
                    w={bw}
                    base={base}
                    scale={y}
                    energy={o.energy}
                    selected={i === sel}
                  />
                ),
            )}
            {avg != null && (
              <>
                <line className="avg-line" x1={x0} x2={x1} y1={y(avg)} y2={y(avg)} />
                <text className="avg-label" x={x1} y={y(avg) - 6} text-anchor="end">
                  {msg("chart.averageShort")}
                  {k0.format(avg)}
                </text>
              </>
            )}
            {ticks.map(([i, t]) => (
              <TimeLabel key={i} x={cx(i)} base={base}>
                {t}
              </TimeLabel>
            ))}
          </>
        )}
      </ScrubChart>
      <Legend
        items={[
          ["ok", msg("chart.grid")],
          ["batt", msg("chart.battery")],
          ...(avg == null ? [] : [["avg", msg("chart.average")] as [LegendKey, string]]),
        ]}
        unit={msg("period.axisUnit", { period: kind === "month" ? msg("period.perDay") : msg("period.perMonth") })}
      />
      <DataTable
        summary={msg("chart.table")}
        head={[
          kind === "month" ? msg("period.day") : msg("period.month"),
          msg("common.used"),
          msg("common.fromBattery"),
          msg("period.outageTable"),
        ]}
        rows={real.map((o) => [
          o.label,
          k0.format(used(o.energy)),
          k0.format(o.energy.batt),
          valueText(o.outMin, (min) => (min ? k1.format(min / HOUR_MIN) : "0")),
        ])}
      />
    </div>
  );
}
