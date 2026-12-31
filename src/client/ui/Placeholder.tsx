/* Quiet shapes in the places of content that is loading. The card is there at once, at its
   real size, so nothing moves later; the shapes appear only when the wait is noticeable
   (states.css), so a quick answer shows no loading state at all. */
import type { ComponentChildren } from "preact";
import { useI18n } from "../i18n/useI18n";
import { Card } from "./Card";

type Size = number | string;

/** One shape. A number is in pixels. */
export function Bone({ width = "100%", height, round }: { width?: Size; height: Size; round?: boolean }) {
  const css = (size: Size) => (typeof size === "number" ? `${size}px` : size);
  return <span className="bone" data-round={round} style={{ inlineSize: css(width), blockSize: css(height) }} />;
}

/** `silent` for all but one of the placeholders on a screen: a screen reader meets the wait once. */
interface Quiet {
  silent?: boolean;
}

export function Placeholder({
  className = "",
  silent,
  children,
}: Quiet & { className?: string; children: ComponentChildren }) {
  const { t: msg } = useI18n();
  const says = silent
    ? ({ "aria-hidden": true } as const)
    : ({ role: "progressbar", "aria-label": msg("common.loading") } as const);
  return (
    <div className={`placeholder ${className}`} {...says}>
      {children}
    </div>
  );
}

/** Two tiles over a chart: a day, a month, a year. */
export function ChartPlaceholder({ silent }: Quiet) {
  return (
    <Placeholder silent={silent}>
      <div className="tiles">
        <Bone height={118} />
        <Bone height={118} />
      </div>
      <span className="bone-chart">
        <Bone height="100%" />
      </span>
      <Bone width="60%" height={14} />
    </Placeholder>
  );
}

/** Lines of text or measurements. */
export function RowsPlaceholder({ rows = 4, silent }: Quiet & { rows?: number }) {
  return (
    <Placeholder className="is-rows" silent={silent}>
      {Array.from({ length: rows }, (_, i) => (
        <Bone key={i} width={i % 2 ? "72%" : "100%"} height={18} />
      ))}
    </Placeholder>
  );
}

/** A period of History: its chart, and the list beside or below it. */
export function PeriodPlaceholder() {
  return (
    <>
      <Card>
        <ChartPlaceholder />
      </Card>
      <Card>
        <RowsPlaceholder silent />
      </Card>
    </>
  );
}
