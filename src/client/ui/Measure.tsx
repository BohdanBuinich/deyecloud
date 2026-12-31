/* Small read-only pieces for numbers: a value with its unit, bars, key/value lists,
   pills. Every bar takes a 0…1 share and clamps it, so no value can draw outside. */
import type { ComponentChildren } from "preact";
import { HOUR_MIN } from "../../shared/durations";
import { used, type Energy } from "../domain/energy";
import { NBSP, NO_VALUE, share } from "../domain/format";
import { useI18n } from "../i18n/useI18n";
import { Icon, type IconName } from "./Icon";

export type Tone = "ok" | "batt" | "low" | "stale" | "accent";

/** A small unit after its number, on the same line. */
export function Unit({ children }: { children: ComponentChildren }) {
  return (
    <small>
      {NBSP}
      {children}
    </small>
  );
}

/** "3.21 kW": the number large, the unit small, never split across lines. */
export function Value({ v, unit, className = "" }: { v: ComponentChildren; unit?: string; className?: string }) {
  return (
    <span className={`value num ${className}`}>
      {v}
      {unit && v !== NO_VALUE ? <Unit>{unit}</Unit> : null}
    </span>
  );
}

/** A filled track: value / max. */
export function Meter({
  value,
  max,
  tone = "ok",
  label,
}: {
  value: number | null;
  max: number | null;
  tone?: Tone;
  label?: string;
}) {
  return (
    <span
      className="meter"
      data-tone={tone}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <i style={{ inlineSize: `${share(value, max) * 100}%` }} />
    </span>
  );
}

/** Under a number of a table: its size beside the largest of its column. */
export function PeakBar({ value, peak }: { value: number | null; peak: number }) {
  if (value == null || peak <= 0) return null;
  return (
    <span className="peak-bar" aria-hidden="true">
      <i style={{ inlineSize: `${share(Math.abs(value), peak) * 100}%` }} />
    </span>
  );
}

/** Grid / battery parts of the energy used, side by side with a 2 px gap. */
export function SplitBar({ energy }: { energy: Energy }) {
  const { grid, batt } = energy,
    total = used(energy);
  return (
    <span className="split" aria-hidden="true">
      {grid > 0 && <i data-tone="ok" style={{ flexGrow: grid / total }} />}
      {batt > 0 && <i data-tone="batt" style={{ flexGrow: batt / total }} />}
    </span>
  );
}

/** Stretches of a span [from, to) on one track, with an optional "now" tick. */
export function Timeline({
  from,
  to,
  marks,
  now,
  tone = "batt",
}: {
  from: number;
  to: number;
  marks: { from: number; to: number }[];
  now?: number | null;
  tone?: Tone;
}) {
  const at = (t: number) => share(t - from, to - from) * 100;
  return (
    <span className="timeline" data-tone={tone} aria-hidden="true">
      {marks.map((m) => (
        <i
          key={m.from}
          style={{ insetInlineStart: `${at(m.from)}%`, inlineSize: `max(3px, ${at(m.to) - at(m.from)}%)` }}
        />
      ))}
      {now != null && now < to && <b style={{ insetInlineStart: `${at(now)}%` }} />}
    </span>
  );
}

/** A definition list of labelled numbers, laid out as a grid of cells. */
export function KeyValues({
  rows,
}: {
  rows: { k: string; v: ComponentChildren; unit?: string; detail?: ComponentChildren }[];
}) {
  return (
    <dl className="kv">
      {rows.map(({ k, v, unit, detail }) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>
            <Value v={v} unit={unit} />
            {detail && <span className="kv-detail">{detail}</span>}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function Pill({ icon, tone, children }: { icon?: IconName; tone?: Tone; children: ComponentChildren }) {
  return (
    <span className="pill" data-tone={tone}>
      {icon && <Icon name={icon} />}
      {children}
    </span>
  );
}

/** A labelled summary block: icon + title, a big value, a bar and a caption. */
export function Tile({
  icon,
  tone,
  title,
  value,
  bar,
  caption,
}: {
  icon: IconName;
  tone: Tone;
  title: string;
  value: ComponentChildren;
  bar?: ComponentChildren;
  caption?: ComponentChildren;
}) {
  return (
    <div className="tile">
      <p className="tile-title">
        <span className="tile-icon" data-tone={tone}>
          <Icon name={icon} />
        </span>
        {title}
      </p>
      <p className="tile-value">{value}</p>
      {bar}
      {caption && <p className="tile-caption">{caption}</p>}
    </div>
  );
}

/** How the charge moved, in percent points: green arrow up, red arrow down. */
export function ChargeChange({ from, to }: { from: number | null; to: number }) {
  const { t: msg } = useI18n();
  const n = Math.round(to) - Math.round(from ?? to);
  if (!n) return null;
  const up = n > 0;
  return (
    <span
      className="delta"
      data-tone={up ? "ok" : "low"}
      title={msg("measure.chargeDelta", { up: up ? "yes" : "no", percent: Math.abs(n) })}
    >
      <Icon name={up ? "up" : "down"} />
      <span className="num">{Math.abs(n)}</span>
      <span className="sr">{up ? msg("measure.gainedSuffix") : msg("measure.lostSuffix")}</span>
    </span>
  );
}

/** "3 h 34 min" with small units. */
export function Duration({ min }: { min: number }) {
  const { t: msg } = useI18n();
  const m = Math.max(0, Math.round(min)),
    h = Math.floor(m / HOUR_MIN),
    r = m % HOUR_MIN;
  return (
    <span className="value num">
      {h > 0 && (
        <>
          {h}
          <Unit>{msg("unit.hour")}</Unit>
        </>
      )}
      {h > 0 && r > 0 && " "}
      {(r > 0 || !h) && (
        <>
          {r}
          <Unit>{msg("unit.min")}</Unit>
        </>
      )}
    </span>
  );
}
