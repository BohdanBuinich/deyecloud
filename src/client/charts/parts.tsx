/* Pieces around the plots: the energy readout, the legend, the data table toggle. */
import type { ComponentChildren } from "preact";
import { used, type Energy } from "../domain/energy";
import { useI18n } from "../i18n/useI18n";
import { batteryIcon } from "../ui/battery";
import { Icon } from "../ui/Icon";
import { Delta, Pill, SplitBar } from "../ui/Measure";

/** Selected slot: its time, total use, the grid / battery split. */
export function EnergyReadout({
  title,
  aside,
  energy,
  none,
  fmt,
}: {
  title: string;
  aside?: ComponentChildren;
  energy: Energy;
  none?: boolean;
  fmt: (v: number) => string;
}) {
  const { t: msg } = useI18n();
  return (
    <>
      <div className="readout-top">
        <span className="readout-title num">{title}</span>
        {aside}
      </div>
      <p className="readout-value">
        {none ? (
          <span className="readout-none">{msg("common.noData")}</span>
        ) : (
          <span className="value num">
            {fmt(used(energy))}
            <small>
              {"\u00a0"}
              {msg("unit.kwh")}
            </small>
          </span>
        )}
      </p>
      {none ? <span className="split" aria-hidden="true" /> : <SplitBar energy={energy} />}
      <p className="readout-keys">
        <span>
          <i className="key" data-key="ok" />
          <b className="num">{none ? "—" : fmt(energy.grid)}</b>
          {msg("chart.fromGrid")}
        </span>
        <span>
          <i className="key" data-key="batt" />
          <b className="num">{none ? "—" : fmt(energy.batt)}</b>
          {msg("chart.fromBattery")}
        </span>
      </p>
    </>
  );
}

/** Charge at the end of the slot, and how it moved during the slot. */
export function SocPill({ from, to }: { from: number | null; to: number | null }) {
  if (to == null) return null;
  return (
    <Pill icon={batteryIcon(to)}>
      <b className="num">{Math.round(to)}%</b>
      <Delta n={Math.round(to) - Math.round(from ?? to)} />
    </Pill>
  );
}

/** Hours without mains in the slot. */
export function OutagePill({ min }: { min: number | null }) {
  const {
    t: msg,
    format: { k0, k1 },
  } = useI18n();
  if (min == null) return <Pill>{msg("chart.noDataLower")}</Pill>;
  if (!min)
    return (
      <Pill icon="check" tone="ok">
        {msg("chart.noOutages")}
      </Pill>
    );
  const h = min / 60;
  return (
    <Pill icon="pylonOff" tone="batt">
      <b className="num">
        {h >= 10 ? k0.format(h) : k1.format(h)}
        {"\u00a0"}
        {msg("unit.hour")}
      </b>
      {msg("chart.outageSuffix")}
    </Pill>
  );
}

export type LegendKey = "ok" | "batt" | "off" | "line" | "avg" | "missing";
export function Legend({ items, unit }: { items: [LegendKey, string][]; unit?: string }) {
  return (
    <div className="legend">
      {items.map(([k, t]) => (
        <span key={k}>
          <i className="key" data-key={k} />
          {t}
        </span>
      ))}
      {unit && <span className="legend-unit">{unit}</span>}
    </div>
  );
}

/** The same numbers as a table, behind a disclosure. */
export function DataTable({ summary, head, rows }: { summary: string; head: string[]; rows: (string | number)[][] }) {
  return (
    <details className="data-table">
      <summary>
        <Icon name="list" />
        {summary}
      </summary>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              {head.map((h) => (
                <th key={h} scope="col">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(([first, ...rest], i) => (
              <tr key={i}>
                <th scope="row">{first}</th>
                {rest.map((c, j) => (
                  <td key={j}>{c}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
