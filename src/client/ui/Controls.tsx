/* Choice controls: a segmented switch (one of a few options) and section tabs. */
import type { ComponentChildren } from "preact";
import { Icon } from "./Icon";

/** One of a few options, all visible, of equal width. */
export function Segmented<T extends string | number>({
  label,
  options,
  value,
  onChange,
  className = "",
}: {
  label: string;
  options: readonly (readonly [T, ComponentChildren])[];
  value: T;
  onChange: (v: T) => void;
  className?: string;
}) {
  return (
    <div className={`segmented ${className}`} role="group" aria-label={label}>
      {options.map(([k, text]) => (
        <button key={String(k)} type="button" aria-pressed={value === k} onClick={() => onChange(k)}>
          {text}
        </button>
      ))}
    </div>
  );
}

/** Previous / next stepping around a title (a date, a month, a year). */
export function Stepper({
  title,
  onPrev,
  onNext,
  canNext,
  prevLabel,
  nextLabel,
}: {
  title: ComponentChildren;
  onPrev: () => void;
  onNext: () => void;
  canNext: boolean;
  prevLabel: string;
  nextLabel: string;
}) {
  return (
    <div className="stepper">
      <button type="button" className="icon-btn" aria-label={prevLabel} onClick={onPrev}>
        <Icon name="chevL" />
      </button>
      <b aria-live="polite">{title}</b>
      <button type="button" className="icon-btn" aria-label={nextLabel} disabled={!canNext} onClick={onNext}>
        <Icon name="chevR" />
      </button>
    </div>
  );
}
