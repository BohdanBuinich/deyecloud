/* A bar of energy by source: grid on the baseline, battery on top. */
import { used, type Energy } from "../domain/energy";

const CORNER = 3;
/** A part smaller than this (kWh) is not drawn. */
const VISIBLE = 0.02;

/** A bar with only its top end rounded (anchored to the baseline). */
function barPath(x: number, y: number, w: number, h: number): string {
  if (h <= 0 || w <= 0) return "";
  const r = Math.min(CORNER, h, w / 2);
  return `M${x} ${y + h}V${y + r}Q${x} ${y} ${x + r} ${y}H${x + w - r}Q${x + w} ${y} ${x + w} ${y + r}V${y + h}Z`;
}

/** Grid part on the baseline, battery part on top, a 2 px surface gap between. */
export function StackedBar({
  x,
  w,
  base,
  scale,
  energy,
  selected,
}: {
  x: number;
  w: number;
  base: number;
  scale: (v: number) => number;
  energy: Energy;
  selected: boolean;
}) {
  const g = energy.grid > VISIBLE,
    b = energy.batt > VISIBLE;
  const yg = scale(energy.grid),
    yt = scale(used(energy));
  return (
    <g className={`bar-group${selected ? " is-sel" : ""}`}>
      {b && <path className="bar" data-tone="batt" d={barPath(x, yt, w, yg - yt - (g ? 2 : 0))} />}
      {g &&
        (b ? (
          <rect className="bar" data-tone="ok" x={x} y={yg} width={w} height={base - yg} />
        ) : (
          <path className="bar" data-tone="ok" d={barPath(x, yg, w, base - yg)} />
        ))}
    </g>
  );
}
