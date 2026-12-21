/* Shared chart frame with a readout and a selection controlled by touch, mouse or keyboard. */
import { type ComponentChildren } from "preact";
import { useRef, useState } from "preact/hooks";

export interface Slot { text: string; time?: number; dotY?: number | null }

export interface Geometry {
  w: number; h: number;        // plot size in CSS px (= viewBox)
  x0: number; slot: number;    // left edge of slot 0 and the slot width
  cursor: [number, number][];  // vertical extents of the cursor line, one per plot
}

export function ScrubChart({ slots, initial, geo, label, readout, markers, children }: {
  slots: (Slot | null)[];      // null = no data there; the cursor skips it
  initial: number;
  geo: Geometry;
  label: string;
  readout: (i: number) => ComponentChildren;
  markers?: (i: number) => ComponentChildren;
  children: (selected: number) => ComponentChildren;
}) {
  const valid = slots.flatMap((s, i) => (s ? [i] : []));
  const first = valid[0] ?? 0, last = valid[valid.length - 1] ?? 0;
  const nearest = (i: number) => valid.reduce((best, v) => (Math.abs(v - i) < Math.abs(best - i) ? v : best), valid[0] ?? 0);

  // Time-series selections follow the selected timestamp through visibility changes and refreshes.
  // Charts with numbered slots reset the selection when the data shape changes.
  const signature = `${slots.length}:${initial}:${valid.length}`;
  const [pick, setPick] = useState<{ signature: string; index: number; time?: number } | null>(null);
  const manual = pick?.time != null ? slots.findIndex((slot) => slot?.time === pick.time)
    : pick?.signature === signature ? pick.index : -1;
  const sel = slots[manual] ? manual : nearest(initial);
  const select = (index: number) => {
    const time = slots[index]?.time;
    setPick((previous) => previous?.index === index && previous.time === time && previous.signature === signature
      ? previous : { signature, index, time });
  };

  const svgRef = useRef<SVGSVGElement>(null);
  const pointerRef = useRef<number | null>(null);
  const release = (event: PointerEvent) => { if (pointerRef.current === event.pointerId) pointerRef.current = null; };
  const fromPointer = (clientX: number) => {
    const r = svgRef.current!.getBoundingClientRect();
    select(nearest(Math.floor(((clientX - r.left) / r.width * geo.w - geo.x0) / geo.slot)));
  };
  const step = (d: number) => {
    let i = sel + d;
    while (i >= first && i <= last && !slots[i]) i += d;
    return slots[i] ? i : sel;
  };

  const cur = slots[sel];
  const cx = geo.x0 + (sel + 0.5) * geo.slot;
  return (
    <figure className="chart">
      <div className="readout" aria-hidden="true">{cur ? readout(sel) : null}</div>
      <svg
        ref={svgRef}
        className="plot"
        viewBox={`0 0 ${geo.w} ${geo.h}`}
        width={geo.w}
        height={geo.h}
        tabIndex={0}
        role="slider"
        aria-label={label}
        aria-valuemin={first}
        aria-valuemax={last}
        aria-valuenow={sel}
        aria-valuetext={cur?.text}
        onPointerDown={(e) => {
          if (!e.isPrimary || e.button !== 0) return;
          e.currentTarget.dataset.pointer = "";
          pointerRef.current = e.pointerId;
          e.currentTarget.setPointerCapture?.(e.pointerId);
          fromPointer(e.clientX);
        }}
        onPointerMove={(e) => { if (pointerRef.current === e.pointerId || e.pointerType === "mouse") fromPointer(e.clientX); }}
        onPointerUp={release}
        onPointerCancel={release}
        onLostPointerCapture={release}
        onBlur={(e) => { delete e.currentTarget.dataset.pointer; }}
        onKeyDown={(e) => {
          delete e.currentTarget.dataset.pointer;
          const next = { ArrowLeft: step(-1), ArrowDown: step(-1), ArrowRight: step(1), ArrowUp: step(1), Home: first, End: last }[e.key];
          if (next != null) { e.preventDefault(); select(next); }
        }}
      >
        {children(sel)}
        {cur && (
          <g className="cursor" transform={`translate(${cx.toFixed(1)} 0)`}>
            {geo.cursor.map(([y1, y2]) => <line key={y1} y1={y1} y2={y2} />)}
            {cur.dotY != null && <circle cy={cur.dotY} r={4.5} />}
            {markers?.(sel)}
          </g>
        )}
      </svg>
    </figure>
  );
}

/** A bar with only its top end rounded (anchored to the baseline). */
function barPath(x: number, y: number, w: number, h: number, r = 3): string {
  if (h <= 0 || w <= 0) return "";
  r = Math.min(r, h, w / 2);
  return `M${x} ${y + h}V${y + r}Q${x} ${y} ${x + r} ${y}H${x + w - r}Q${x + w} ${y} ${x + w} ${y + r}V${y + h}Z`;
}

/** Grid part on the baseline, battery part on top, a 2 px surface gap between. */
export function StackedBar({ x, w, base, scale, grid, batt }: { x: number; w: number; base: number; scale: (v: number) => number; grid: number; batt: number }) {
  const g = grid > 0.02, b = batt > 0.02;
  const yg = scale(grid), yt = scale(grid + batt);
  return (
    <>
      {b && <path className="bar" data-tone="batt" d={barPath(x, yt, w, yg - yt - (g ? 2 : 0))} />}
      {g && (b ? <rect className="bar" data-tone="ok" x={x} y={yg} width={w} height={base - yg} /> : <path className="bar" data-tone="ok" d={barPath(x, yg, w, base - yg)} />)}
    </>
  );
}

/** A "nice" axis maximum and step for values up to `top`, about four steps. */
export function niceAxis(top: number): { max: number; step: number } {
  const t = Math.max(top, 1e-9);
  const mag = 10 ** Math.floor(Math.log10(t));
  const step = [0.1, 0.2, 0.25, 0.5, 1, 2, 2.5, 5, 10].map((k) => k * mag).find((s) => t / s <= 4) ?? 10 * mag;
  return { max: Math.ceil(t / step) * step, step };
}
