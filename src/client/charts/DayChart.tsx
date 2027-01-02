/* One day: charge (%) on top, hourly use by source below, on one time axis. Time
   without mains is shaded, missing data hatched, the future greyed, "now" marked. */
import { useId } from "preact/hooks";
import { HOUR_S } from "../../shared/durations";
import type { Sample } from "../../shared/power";
import { pad2, type HourSlots } from "../../shared/siteTime";
import type { DayModel } from "../domain/day";
import { roundedEnergy, used } from "../domain/energy";
import { endTime, hhmm, NO_VALUE, roundKwh, valueText } from "../domain/format";
import { useI18n } from "../i18n/useI18n";
import { chargePlot } from "./chargePlot";
import { DataTable, EnergyReadout, Legend, SocPill } from "./parts";
import { ChartBox, LABELS_H, TimeLabel, usePlot, ValueLine } from "./plot";
import { niceAxis } from "./scale";
import { ScrubChart, type Slot } from "./ScrubChart";
import { StackedBar } from "./StackedBar";

export function DayChart({
  model,
  samples,
  slots: { starts, hours, end },
  now,
}: {
  model: DayModel;
  samples: Sample[];
  slots: HourSlots;
  now: number;
}) {
  const {
    t: msg,
    format: { kwh, axisN },
  } = useI18n();
  const uid = useId().replace(/:/g, "");
  const plot = usePlot(30);
  const { box, w, x0, x1, roomy } = plot;

  /* Geometry. */
  const n = starts.length,
    slot = (x1 - x0) / n;
  const socTop = 26,
    socH = roomy ? 76 : 48;
  const useTop = socTop + socH + 36,
    base = useTop + (roomy ? 132 : 76);
  const h = base + LABELS_H;
  const areas: [number, number][] = [
    [socTop, socTop + socH],
    [useTop, base],
  ];

  const x = (t: number) => {
    if (t <= starts[0]) return x0;
    if (t >= end) return x1;
    let i = 0;
    while (i < n - 1 && starts[i + 1] <= t) i++;
    return x0 + (i + (t - starts[i]) / ((starts[i + 1] ?? end) - starts[i])) * slot;
  };
  const ySoc = (s: number) => socTop + (1 - s / 100) * socH;
  const past = model.hours.flatMap((o, h) => (o.known ? [{ ...o, h }] : []));
  const { max: maxE } = niceAxis(Math.max(0.5, ...past.map((o) => used(o.energy))));
  const yUse = (v: number) => base - (v / maxE) * (base - useTop);
  const nowX = now < end ? x(now) : null;

  const charge = chargePlot(samples, { from: starts[0], to: end, x, y: ySoc });

  /* Slots: one per hour up to now. */
  const range = (i: number) => {
    const o = model.hours[i];
    return `${hhmm(o.from)}–${o.to > now ? hhmm(now) : endTime(o.to, end)}`;
  };
  const written = model.hours.map((o) => roundedEnergy(o.energy, roundKwh));
  const slots: (Slot | null)[] = model.hours.map((o, i) =>
    o.future
      ? null
      : {
          text: `${range(i)}: ${!o.known ? msg("chart.noDataLower") : msg("day.readoutA11y", { total: kwh(used(written[i])), grid: kwh(written[i].grid), battery: kwh(written[i].batt) })}${o.socTo != null ? msg("day.chargeA11y", { charge: Math.round(o.socTo) }) : ""}.`,
          dotY: o.socTo != null ? ySoc(o.socTo) : null,
        },
  );
  const lastIdx = slots.findLastIndex((s) => s != null);
  // Default to the last full hour; the running hour only once it is half done.
  const running = lastIdx >= 0 && model.hours[lastIdx].to > now;
  const initial = running && lastIdx > 0 && now - model.hours[lastIdx].from < HOUR_S / 2 ? lastIdx - 1 : lastIdx;
  const ticks = roomy ? [0, 3, 6, 9, 12, 15, 18, 21] : [0, 6, 12, 18];
  const bw = slot * 0.62;

  if (lastIdx < 0) return <ChartBox box={box} empty={msg("day.noData")} />;
  return (
    <ChartBox box={box}>
      <ScrubChart
        slots={slots}
        initial={initial}
        geo={{ w, h, x0, slot, cursor: areas }}
        label={msg("day.chartA11y")}
        readout={(i) => {
          const o = model.hours[i];
          return (
            <EnergyReadout
              title={range(i) + (o.to > now ? msg("day.currentHour") : "")}
              aside={<SocPill from={o.socFrom} to={o.socTo} />}
              energy={written[i]}
              none={!o.known}
              fmt={kwh}
            />
          );
        }}
      >
        {(sel) => (
          <>
            <defs>
              <pattern
                id={`hatch-${uid}`}
                width="5"
                height="5"
                patternUnits="userSpaceOnUse"
                patternTransform="rotate(45)"
              >
                <line x1="0" y1="0" x2="0" y2="5" className="hatch" />
              </pattern>
            </defs>
            {nowX != null &&
              areas.map(([y1, y2]) => (
                <rect key={y1} className="future" x={nowX} y={y1} width={x1 - nowX} height={y2 - y1} />
              ))}
            {model.spans
              .filter((s) => s.on !== true)
              .flatMap((s) =>
                areas.map(([y1, y2]) => (
                  <rect
                    key={`${s.from}-${y1}`}
                    className={s.on === false ? "band-off" : "band-none"}
                    x={x(s.from)}
                    y={y1}
                    width={Math.max(x(s.to) - x(s.from), 1.5)}
                    height={y2 - y1}
                    fill={s.on === false ? undefined : `url(#hatch-${uid})`}
                  />
                )),
              )}
            <text className="plot-title" x={0} y={12}>
              {msg("chart.chargeAxis")}
            </text>
            <text className="plot-title" x={0} y={useTop - 12}>
              {msg("chart.usageAxis")}
            </text>
            <ValueLine plot={plot} y={ySoc(100)}>
              100
            </ValueLine>
            <ValueLine plot={plot} y={ySoc(0)} base>
              0
            </ValueLine>
            <ValueLine plot={plot} y={yUse(maxE)}>
              {axisN.format(maxE)}
            </ValueLine>
            <ValueLine plot={plot} y={base} base>
              0
            </ValueLine>
            {ticks
              .filter((hr) => hours.includes(hr))
              .map((hr) => (
                <TimeLabel key={hr} x={x(starts[hours.indexOf(hr)])} base={base} anchor={hr === 0 ? "start" : "middle"}>
                  {pad2(hr)}:00
                </TimeLabel>
              ))}
            <TimeLabel x={x1} base={base} anchor="end">
              24:00
            </TimeLabel>
            {charge.area && <path className="soc-area" d={charge.area} />}
            {charge.line && <path className="soc-line" d={charge.line} />}
            {charge.isolated.map(({ x, y }) => (
              <circle key={x} className="soc-point" cx={x} cy={y} r="1.5" />
            ))}
            {past.map((o) => (
              <StackedBar
                key={o.h}
                x={x0 + o.h * slot + (slot - bw) / 2}
                w={bw}
                base={base}
                scale={yUse}
                energy={o.energy}
                selected={o.h === sel}
              />
            ))}
            {nowX != null &&
              areas.map(([y1, y2]) => <line key={y1} className="now-line" x1={nowX} x2={nowX} y1={y1} y2={y2} />)}
          </>
        )}
      </ScrubChart>
      <Legend
        items={[
          ["ok", msg("chart.grid")],
          ["batt", msg("chart.battery")],
          ["off", msg("chart.outage")],
          ["line", msg("chart.charge")],
        ]}
      />
      <DataTable
        summary={msg("day.table")}
        head={[msg("day.hour"), msg("day.gridEnergy"), msg("day.batteryEnergy"), msg("common.charge")]}
        rows={model.hours
          .map((o, i) => ({ ...o, energy: written[i] }))
          .filter((o) => !o.future)
          .map((o) => [
            hhmm(o.from),
            o.known ? kwh(o.energy.grid) : NO_VALUE,
            o.known ? kwh(o.energy.batt) : NO_VALUE,
            valueText(o.socTo, (soc) => `${Math.round(soc)}%`),
          ])}
      />
    </ChartBox>
  );
}
