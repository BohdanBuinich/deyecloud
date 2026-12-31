/* What index.html says before the app runs, and the app keeps up to date after. The build
   writes these values into the page (vite.config.ts). Imports nothing: Node loads it too. */

/** The names of what a device remembers. A renamed key forgets what residents have chosen. */
export const STORAGE_KEYS = {
  theme: "deye_theme",
  pinchZoom: "deye_pinch_zoom",
  language: "deye_language",
  role: "deye:role",
  station: "deye:station",
} as const;

/** The browser's bar, in the page's background colour (--bg in styles/tokens.css). */
export const BAR_COLOUR = { light: "#f3f1ec", dark: "#0b0d10" } as const;

const VIEWPORT = "width=device-width, initial-scale=1, viewport-fit=cover";
export const viewport = (zoom: boolean): string => (zoom ? VIEWPORT : `${VIEWPORT}, maximum-scale=1, user-scalable=no`);
