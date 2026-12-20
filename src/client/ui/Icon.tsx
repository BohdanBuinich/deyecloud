/* Custom icon set: 24 grid, 1.75 stroke, rounded joins. Decorative by default
   (aria-hidden); the text next to an icon always carries the meaning. */
import type { ComponentChildren, CSSProperties } from "preact";

// A white "knock-out" under a slash so it reads on any background (--knock).
const knock = (d: string) => <><path d={d} stroke="var(--knock, var(--surface))" stroke-width={4.5} /><path d={d} /></>;
const PYLON = "M12 2.8 7.2 21.2M12 2.8l4.8 18.4M4.8 7.2h14.4M6.6 7.2 5 10.2M17.4 7.2l1.6 3M9.4 12.2h5.2M8.2 16.8h7.6M9.4 12.2l6 4.6M14.6 12.2l-6 4.6";

export const ICONS = {
  logo: <><path d="M4 20.5V9.2L12 4l8 5.2v11.3" /><path d="m12.8 9.2-2.6 4h3.6l-2.6 4" /><path d="M2.5 20.5h19" /></>,
  pylon: <path d={PYLON} />,
  pylonOff: <><path d={PYLON} />{knock("M3.5 3.5l17 17")}</>,
  battery: <><rect x="6.5" y="4.6" width="11" height="16.6" rx="2.8" /><path d="M10 2.6h4" /><path d="M9.4 16.8h5.2M9.4 13.2h5.2" /></>,
  batteryLow: <><rect x="6.5" y="4.6" width="11" height="16.6" rx="2.8" /><path d="M10 2.6h4" /><path d="M9.4 17.6h5.2" /><path d="M12 8.2v3.6" /></>,
  building: <><path d="M3 21h18" /><path d="M5.5 21V5.8c0-.6.4-1 1-1.1l7-1.6c.6-.1 1.2.3 1.2 1V21" /><path d="M14.7 9.5h3c.6 0 1 .4 1 1V21" /><path d="M8.6 8.4h2.6M8.6 12h2.6M8.6 15.6h2.6" /></>,
  inverter: <><rect x="3.6" y="4.8" width="16.8" height="14.4" rx="3.4" /><path d="M7.2 12c1.1-2.4 2.4-2.4 3.4 0s2.3 2.4 3.4 0 2.3-2.4 2.8 0" /></>,
  offline: <><path d="M8.8 18.6h7.4a4.3 4.3 0 0 0 1.2-8.4A6 6 0 0 0 7 8.7" /><path d="M6.2 10.4a4.2 4.2 0 0 0 .3 8.2" />{knock("M3.5 3.5l17 17")}</>,
  alert: <><path d="M10.3 4.6 3 17.4c-.8 1.3.2 3 1.7 3h14.6c1.5 0 2.5-1.7 1.7-3L13.7 4.6a2 2 0 0 0-3.4 0Z" /><path d="M12 9.5v4.2M12 16.9h.01" /></>,
  info: <><circle cx="12" cy="12" r="8.6" /><path d="M12 11.2v4.9M12 7.9h.01" /></>,
  up: <path d="M12 19V5.5M6.5 11 12 5.5l5.5 5.5" />,
  down: <path d="M12 5v13.5M6.5 13l5.5 5.5 5.5-5.5" />,
  clock: <><circle cx="12" cy="12" r="8.6" /><path d="M12 7.4V12l3.1 2" /></>,
  now: <><circle cx="12" cy="12" r="3.2" /><path d="M5.6 5.6a9 9 0 0 0 0 12.8M18.4 5.6a9 9 0 0 1 0 12.8" /></>,
  history: <><path d="M3.5 20.5h17" /><rect x="5.2" y="11" width="3.2" height="6.5" rx="1" /><rect x="10.4" y="5.5" width="3.2" height="12" rx="1" /><rect x="15.6" y="8.6" width="3.2" height="8.9" rx="1" /></>,
  check: <path d="m5.2 12.6 4.2 4.2L18.8 7.4" />,
  chevL: <path d="m14.5 6-6 6 6 6" />,
  chevR: <path d="m9.5 6 6 6-6 6" />,
  refresh: <><path d="M19.4 12.6A7.5 7.5 0 0 1 6 16.8M4.6 11.4A7.5 7.5 0 0 1 18 7.2" /><path d="M18.6 3.6v3.8h-3.8M5.4 20.4v-3.8h3.8" /></>,
  temp: <><path d="M10 13.8V5a2 2 0 1 1 4 0v8.8a4 4 0 1 1-4 0Z" /><path d="M12 9.5v7" /></>,
  sun: <><circle cx="12" cy="12" r="3.8" /><path d="M12 2.8v2M12 19.2v2M2.8 12h2M19.2 12h2M5.5 5.5l1.4 1.4M17.1 17.1l1.4 1.4M5.5 18.5l1.4-1.4M17.1 6.9l1.4-1.4" /></>,
  moon: <path d="M19.6 14.6A8 8 0 0 1 9.4 4.4a8 8 0 1 0 10.2 10.2Z" />,
  split: <><circle cx="12" cy="12" r="8.6" /><path d="M12 3.4a8.6 8.6 0 0 1 0 17.2Z" fill="currentColor" /></>,
  lock: <><rect x="4.8" y="10.4" width="14.4" height="10.4" rx="2.8" /><path d="M8.2 10.4V7.8a3.8 3.8 0 0 1 7.6 0v2.6" /><path d="M12 14.4v2.4" /></>,
  // Small badges: a solid body stays legible at 10–12 px.
  lockSolid: <><path d="M8.4 10.6V8.2a3.6 3.6 0 0 1 7.2 0v2.4" stroke-width={2.4} /><rect x="5.2" y="10.2" width="13.6" height="10.4" rx="2.6" fill="currentColor" stroke="none" /></>,
  erase: <><path d="M9.2 5.5h10.3c.8 0 1.5.7 1.5 1.5v10c0 .8-.7 1.5-1.5 1.5H9.2L3 12l6.2-6.5Z" /><path d="m11.8 9.6 4.8 4.8M16.6 9.6l-4.8 4.8" /></>,
  gear: <><path d="M4 7.5h9M17 7.5h3M4 16.5h3M11 16.5h9" /><circle cx="15" cy="7.5" r="2.2" /><circle cx="9" cy="16.5" r="2.2" /></>,
  list: <><path d="M9 6.5h11M9 12h11M9 17.5h11" /><path d="M4.5 6.5h.01M4.5 12h.01M4.5 17.5h.01" stroke-width={2.6} /></>,
  close: <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" />,
  arrowR: <path d="M5 12h14M13 6l6 6-6 6" />,
  code: <><path d="m8.5 7-5 5 5 5M15.5 7l5 5-5 5" /></>,
} satisfies Record<string, ComponentChildren>;
export type IconName = keyof typeof ICONS;

export function Icon({ name, className = "" }: { name: IconName; className?: string }) {
  return <svg className={`i ${className}`} viewBox="0 0 24 24" aria-hidden="true">{ICONS[name]}</svg>;
}

/** An icon drawn inside another SVG (the flow diagram). */
export function SvgIcon({ name, x, y, size, style }: { name: IconName; x: number; y: number; size: number; style?: CSSProperties }) {
  return <svg x={x} y={y} width={size} height={size} viewBox="0 0 24 24" className="i" style={style} aria-hidden="true">{ICONS[name]}</svg>;
}
