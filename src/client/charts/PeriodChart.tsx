/* A month (a bar per day) or a year (a bar per month): use by source with the
   average as a line. The readout has the same shape as the day chart's. */
import type { Route } from "../app/route";
import { roundedEnergy, used, type Energy } from "../domain/energy";
import { valueText } from "../domain/format";
import { averageTotal, type PeriodItem } from "../domain/period";
import { useI18n } from "../i18n/useI18n";
import { Link } from "../ui/Link";
import { DataTable, EnergyReadout, Legend, type LegendKey, OutagePill } from "./parts";
import { ChartBox, LABELS_H, TimeLabel, usePlot, ValueLine } from "./plot";
import { niceAxis } from "./scale";
import { ScrubChart, type Slot } from "./ScrubChart";
import { StackedBar } from "./StackedBar";

function hasEnergy(o: PeriodItem | null): o is PeriodItem & { energy: Energy } {
  return o?.energy != null;
}

export function PeriodChart({
  kind,
  items,
  placeOf,
}: {
  kind: "month" | "year";
  items: (PeriodItem | null)[];
  /** Where a bar's own day or month is shown. */
  placeOf: (item: PeriodItem) => Route;
}) {
  const {
    t: msg,
    format: { monthShort, k0, axisN, dur },
  } = useI18n();
  const written = ({ energy }: { energy: Energy }) => roundedEnergy(energy, Math.round);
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
            total: k0.format(used(written(o))),
            battery: k0.format(written(o).batt),
            outage: o.outMin ? msg("period.outageA11y", { duration: dur(o.outMin) }) : "",
          }),
        }
      : null,
  );
  const initial = slots.findLastIndex((s) => s != null);

  if (!real.length) return <ChartBox box={box} empty={msg("period.noUsage")} />;
  return (
    <ChartBox box={box}>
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
              title={o.label}
              current={o.current}
              to={placeOf(o)}
              aside={<OutagePill min={o.outMin} />}
              energy={written(o)}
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
            {avg != null && <line className="avg-line" x1={x0} x2={x1} y1={y(avg)} y2={y(avg)} />}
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
          ...(avg == null ? [] : [["avg", msg("chart.average", { value: k0.format(avg) })] as [LegendKey, string]]),
        ]}
        unit={msg("period.axisUnit", { period: kind === "month" ? msg("period.perDay") : msg("period.perMonth") })}
      />
      <DataTable
        summary={msg("chart.table")}
        head={[
          kind === "month" ? msg("period.day") : msg("period.month"),
          msg("common.used"),
          msg("common.fromBattery"),
          msg("common.withoutPower"),
        ]}
        rows={real.map((o) => [
          <Link key="label" to={placeOf(o)}>
            {o.label}
          </Link>,
          k0.format(used(written(o))),
          k0.format(written(o).batt),
          valueText(o.outMin, (min) => (min ? dur(min) : "0")),
        ])}
      />
    </ChartBox>
  );
}
