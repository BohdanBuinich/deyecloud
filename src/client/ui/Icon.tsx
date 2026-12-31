/* Custom icon set: 24 grid, outlines with rounded joins; sizes and line weights are tokens
   (tokens.css). One icon has one meaning. Decorative by default
   (aria-hidden); the text next to an icon always carries the meaning. */
import type { ComponentChildren } from "preact";
import { LOGO } from "../../shared/logo";

const BATTERY = (
  <>
    <rect x="6" y="4.8" width="12" height="16.6" rx="2.8" />
    <path d="M10 2.4h4" />
  </>
);
/** The wall unit's handles and bolt, as both of its drawings have them. */
const HANDLES = "M5 6.6H3.6a.9.9 0 0 0-.9.9v3.2c0 .5.4.9.9.9H5M19 6.6h1.4c.5 0 .9.4.9.9v3.2c0 .5-.4.9-.9.9H19";

const ICONS = {
  logo: (
    <>
      <path d={LOGO.house} />
      <path d={LOGO.bolt} />
      <path d={LOGO.ground} />
    </>
  ),
  pylon: (
    <path d="M12 2.6 7 21.4M12 2.6l5 18.8M5.4 7.6h13.2M4 12.2h16M5.4 7.6v1.8M18.6 7.6v1.8M4 12.2V14M20 12.2V14M9 14.4l7 4.4M15 14.4l-7 4.4" />
  ),
  // A slash would cut the pylon to pieces: a cross stands beside it.
  pylonOff: (
    <path d="M9.6 2.6 5 20.6M9.6 2.6l2.9 11.2M3.4 7.4h12.4M2.2 11.8h10.6M3.4 7.4V9M15.8 7.4V9M2.2 11.8v1.6M15.6 15.2l5.8 5.8M21.4 15.2l-5.8 5.8" />
  ),
  battery: (
    <>
      {BATTERY}
      <path d="M9.4 17.4h5.2M9.4 13.8h5.2" />
    </>
  ),
  batteryLow: (
    <>
      {BATTERY}
      <path d="M9.4 17.6h5.2M12 8.8v3.6" />
    </>
  ),
  building: (
    <>
      <path d="M2.8 21.2h18.4" />
      <path d="M5 21.2V4.4c0-.9.7-1.6 1.6-1.6h6.8c.9 0 1.6.7 1.6 1.6v16.8M15 9.4h2.4c.9 0 1.6.7 1.6 1.6v10.2M10 21.2v-2.9" />
      <path d="M8.4 6.8h.01M11.6 6.8h.01M8.4 10.6h.01M11.6 10.6h.01M8.4 14.4h.01M11.6 14.4h.01" stroke-width={2.3} />
    </>
  ),
  inverter: (
    <>
      <rect x="5" y="2.8" width="14" height="15.6" rx="2.6" />
      <path d={HANDLES} />
      <path d="M8.8 6.4h6.4M12.7 9.2l-2.2 3h3l-2.2 3M8.6 18.4v2.8M12 18.4v2.8M15.4 18.4v2.8" />
    </>
  ),
  // The same unit with its screen and lights, for 28 px and up.
  inverterUnit: (
    <>
      <rect x="5" y="2" width="14" height="17" rx="2.4" />
      <path d={HANDLES} />
      <rect x="8.2" y="4.7" width="7.6" height="2.8" rx=".7" />
      <path d="m12.7 9.6-2.2 2.6h3l-2.2 2.6M8.8 17h.01M12 17h.01M15.2 17h.01M8.2 19v2.6M12 19v2.6M15.8 19v2.6" />
    </>
  ),
  // The slash is cut out of the cloud in the colour behind it (--knock).
  offline: (
    <>
      <path d="M8.8 18.6h7.4a4.3 4.3 0 0 0 1.2-8.4A6 6 0 0 0 7 8.7" />
      <path d="M6.2 10.4a4.2 4.2 0 0 0 .3 8.2" />
      <path d="M3.5 3.5l17 17" stroke="var(--knock, var(--surface))" stroke-width={4.5} />
      <path d="M3.5 3.5l17 17" />
    </>
  ),
  alert: (
    <>
      <path d="M10.3 4.6 3 17.4c-.8 1.3.2 3 1.7 3h14.6c1.5 0 2.5-1.7 1.7-3L13.7 4.6a2 2 0 0 0-3.4 0Z" />
      <path d="M12 9.5v4.2M12 16.9h.01" />
    </>
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="8.6" />
      <path d="M12 11.2v4.9M12 7.9h.01" />
    </>
  ),
  up: <path d="M12 19V5.5M6.5 11 12 5.5l5.5 5.5" />,
  down: <path d="M12 5v13.5M6.5 13l5.5 5.5 5.5-5.5" />,
  clock: (
    <>
      <circle cx="12" cy="12" r="8.6" />
      <path d="M12 7.4V12l3.1 2" />
    </>
  ),
  now: (
    <>
      <circle cx="12" cy="12" r="3.2" />
      <path d="M5.6 5.6a9 9 0 0 0 0 12.8M18.4 5.6a9 9 0 0 1 0 12.8" />
    </>
  ),
  history: (
    <>
      <path d="M3.5 20.5h17" />
      <rect x="5.2" y="11" width="3.2" height="6.5" rx="1" />
      <rect x="10.4" y="5.5" width="3.2" height="12" rx="1" />
      <rect x="15.6" y="8.6" width="3.2" height="8.9" rx="1" />
    </>
  ),
  phases: (
    <path d="M3 6.5c1.5-2.6 3-2.6 4.5 0s3 2.6 4.5 0 3-2.6 4.5 0 3 2.6 4.5 0M3 12c1.5-2.6 3-2.6 4.5 0s3 2.6 4.5 0 3-2.6 4.5 0 3 2.6 4.5 0M3 17.5c1.5-2.6 3-2.6 4.5 0s3 2.6 4.5 0 3-2.6 4.5 0 3 2.6 4.5 0" />
  ),
  check: <path d="m5.2 12.6 4.2 4.2L18.8 7.4" />,
  chevL: <path d="m14.5 6-6 6 6 6" />,
  chevR: <path d="m9.5 6 6 6-6 6" />,
  refresh: (
    <>
      <path d="M19.4 12.6A7.5 7.5 0 0 1 6 16.8M4.6 11.4A7.5 7.5 0 0 1 18 7.2" />
      <path d="M18.6 3.6v3.8h-3.8M5.4 20.4v-3.8h3.8" />
    </>
  ),
  temp: (
    <>
      <path d="M9.2 13.6V5.4a2.8 2.8 0 0 1 5.6 0v8.2a4.6 4.6 0 1 1-5.6 0Z" />
      <path d="M12 17.2V10" />
    </>
  ),
  sun: (
    <>
      <circle cx="12" cy="12" r="3.8" />
      <path d="M12 2.8v2M12 19.2v2M2.8 12h2M19.2 12h2M5.5 5.5l1.4 1.4M17.1 17.1l1.4 1.4M5.5 18.5l1.4-1.4M17.1 6.9l1.4-1.4" />
    </>
  ),
  moon: <path d="M19.6 14.6A8 8 0 0 1 9.4 4.4a8 8 0 1 0 10.2 10.2Z" />,
  split: (
    <>
      <circle cx="12" cy="12" r="8.6" />
      <path d="M12 3.4a8.6 8.6 0 0 1 0 17.2Z" fill="currentColor" />
    </>
  ),
  lock: (
    <>
      <rect x="4.8" y="10.4" width="14.4" height="10.4" rx="2.8" />
      <path d="M8.2 10.4V7.8a3.8 3.8 0 0 1 7.6 0v2.6" />
      <path d="M12 14.4v2.4" />
    </>
  ),
  // Small badges: a solid body stays legible at 10–12 px.
  lockSolid: (
    <>
      <path d="M8.4 10.6V8.2a3.6 3.6 0 0 1 7.2 0v2.4" stroke-width={2.4} />
      <rect x="5.2" y="10.2" width="13.6" height="10.4" rx="2.6" fill="currentColor" stroke="none" />
    </>
  ),
  erase: (
    <>
      <path d="M9.2 5.5h10.3c.8 0 1.5.7 1.5 1.5v10c0 .8-.7 1.5-1.5 1.5H9.2L3 12l6.2-6.5Z" />
      <path d="m11.8 9.6 4.8 4.8M16.6 9.6l-4.8 4.8" />
    </>
  ),
  gear: (
    <>
      <path d="M10.1 5.3L10.4 2.8L13.6 2.8L13.9 5.3L15.5 5.9L17.4 4.4L19.6 6.6L18.1 8.5L18.7 10.1L21.2 10.4L21.2 13.6L18.7 13.9L18.1 15.5L19.6 17.4L17.4 19.6L15.5 18.1L13.9 18.7L13.6 21.2L10.4 21.2L10.1 18.7L8.5 18.1L6.6 19.6L4.4 17.4L5.9 15.5L5.3 13.9L2.8 13.6L2.8 10.4L5.3 10.1L5.9 8.5L4.4 6.6L6.6 4.4L8.5 5.9Z" />
      <circle cx="12" cy="12" r="2.9" />
    </>
  ),
  sliders: (
    <>
      <path d="M4 7.5h9M17 7.5h3M4 16.5h3M11 16.5h9" />
      <circle cx="15" cy="7.5" r="2.2" />
      <circle cx="9" cy="16.5" r="2.2" />
    </>
  ),
  list: (
    <>
      <path d="M9 6.5h11M9 12h11M9 17.5h11" />
      <path d="M4.5 6.5h.01M4.5 12h.01M4.5 17.5h.01" stroke-width={2.6} />
    </>
  ),
  close: <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" />,
  arrowR: <path d="M5 12h14M13 6l6 6-6 6" />,
  code: (
    <>
      <path d="m8.5 7-5 5 5 5M15.5 7l5 5-5 5" />
    </>
  ),
} satisfies Record<string, ComponentChildren>;
export type IconName = keyof typeof ICONS;

export function Icon({ name, className = "" }: { name: IconName; className?: string }) {
  return (
    <svg className={`i ${className}`} viewBox="0 0 24 24" aria-hidden="true">
      {ICONS[name]}
    </svg>
  );
}

/** A place in the flow diagram. Lines are equally thick at every size there. */
interface Place {
  x: number;
  y: number;
  size: number;
}
const LINE = 1.6;

function Placed({ x, y, size, children }: Place & { children: ComponentChildren }) {
  return (
    <svg
      x={x - size / 2}
      y={y - size / 2}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      className="i"
      style={{ strokeWidth: (LINE * 24) / size }}
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

/** An icon centred on a point of another SVG. */
export const SvgIcon = ({ name, ...place }: Place & { name: IconName }) => <Placed {...place}>{ICONS[name]}</Placed>;

const FULL = 11;
/** The battery filled to its charge, 0…1; a nearly empty one keeps a visible rest. */
export function SvgBattery({ charge, ...place }: Place & { charge: number }) {
  const height = Math.max(1.2, FULL * charge);
  return (
    <Placed {...place}>
      {BATTERY}
      <rect className="battery-level" x="8.8" y={7.6 + FULL - height} width="6.4" height={height} rx="1" />
    </Placed>
  );
}
