import { share } from "../domain/format";

/** A circle filled clockwise to `percent`; its colours and stroke come from the parent. */
export function Ring({ percent, size, radius }: { percent: number | null; size: number; radius: number }) {
  const centre = size / 2;
  const length = 2 * Math.PI * radius;
  const circle = { cx: centre, cy: centre, r: radius };
  return (
    <svg viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
      <circle className="ring-track" {...circle} />
      {percent != null && percent > 0 && (
        <circle className="ring-fill" {...circle} stroke-dasharray={`${length * share(percent, 100)} ${length}`} />
      )}
    </svg>
  );
}
