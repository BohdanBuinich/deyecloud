/* Value axes: round steps, and room around the data. */

const ROUND_STEPS = [0.1, 0.2, 0.25, 0.5, 1, 2, 2.5, 5, 10];

/** A round axis maximum and step for values up to `top`, about four steps. */
export function niceAxis(top: number): { max: number; step: number } {
  const highest = Math.max(top, 1e-9);
  const magnitude = 10 ** Math.floor(Math.log10(highest));
  const step = ROUND_STEPS.map((k) => k * magnitude).find((s) => highest / s <= 4) ?? 10 * magnitude;
  return { max: Math.ceil(highest / step) * step, step };
}

/** The axis for values anywhere: at least `range` when there is one, else round limits a
 *  little outside the data, and never below 0 for values that are not. */
export function valueRange(values: number[], range?: [number, number]): [number, number] {
  const lowest = Math.min(...values),
    highest = Math.max(...values);
  if (range) return [Math.min(range[0], lowest), Math.max(range[1], highest)];
  const room = (highest - lowest) * 0.15 || 1;
  const { step } = niceAxis(highest - lowest + 2 * room);
  const from = Math.floor((lowest - room) / step) * step;
  return [lowest >= 0 ? Math.max(0, from) : from, Math.ceil((highest + room) / step) * step];
}
