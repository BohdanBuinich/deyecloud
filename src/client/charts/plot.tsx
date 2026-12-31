/* The frame every chart draws in: its real width, its value lines and its labels. */
import type { ComponentChildren, RefObject } from "preact";
import { useWidth } from "../hooks/useWidth";
import { Empty } from "../ui/States";

interface Plot {
  box: RefObject<HTMLDivElement | null>;
  /** The drawing's width, and where the plotted area starts and ends. */
  w: number;
  x0: number;
  x1: number;
  /** Wide enough for taller plots and more labels. */
  roomy: boolean;
}

/** The narrowest drawing, and the width from which plots are taller and labels denser. */
const MIN_W = 280,
  ROOMY_W = 560;
/** Room under the plot for the time labels. */
export const LABELS_H = 24;

/** `x0` leaves room for the value labels. */
export function usePlot(x0: number): Plot {
  const [box, width] = useWidth<HTMLDivElement>(340);
  const w = Math.max(MIN_W, width);
  return { box, w, x0, x1: w - 4, roomy: w >= ROOMY_W };
}

/** What a chart stands in and is measured by; `empty` says why there is nothing to draw. */
export function ChartBox({ box, empty, children }: { box: Plot["box"]; empty?: string; children?: ComponentChildren }) {
  return (
    <div ref={box} className={empty ? undefined : "chart-box"}>
      {empty ? <Empty>{empty}</Empty> : children}
    </div>
  );
}

/** A horizontal line at a value, with the value beside it; `base` is the plot's floor. */
export function ValueLine({
  plot: { x0, x1 },
  y,
  base = false,
  children,
}: {
  plot: Plot;
  y: number;
  base?: boolean;
  children: ComponentChildren;
}) {
  return (
    <g>
      <line className={`grid-line${base ? " is-base" : ""}`} x1={x0} x2={x1} y1={y} y2={y} />
      <text className="axis" x={x0 - 6} y={y + 3.5} text-anchor="end">
        {children}
      </text>
    </g>
  );
}

/** A label under the plot whose floor is at `base`. */
export function TimeLabel({
  x,
  base,
  anchor = "middle",
  children,
}: {
  x: number;
  base: number;
  anchor?: "start" | "middle" | "end";
  children: ComponentChildren;
}) {
  return (
    <text className="axis" x={x} y={base + 17} text-anchor={anchor}>
      {children}
    </text>
  );
}
