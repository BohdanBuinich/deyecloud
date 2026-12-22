/* How the app looks on this device: the colour theme and pinch zoom. index.html sets the
   saved theme before the first paint; this keeps it current. */
import { effect, signal } from "@preact/signals";
import { device } from "../app/storage";

export type Theme = "system" | "light" | "dark";
const THEME_KEY = "deye_theme", ZOOM_KEY = "deye_pinch_zoom";
/** The browser bar follows the app, not only the system. */
const BAR = { light: "#f3f1ec", dark: "#0b0d10" };

function savedTheme(): Theme {
  const saved = device.get(THEME_KEY);
  return saved === "light" || saved === "dark" ? saved : "system";
}

export const theme = signal<Theme>(savedTheme());
export const pinchZoom = signal(device.get(ZOOM_KEY) === "true");

/** Applies both now and at every change. */
export function installAppearance(): void {
  const root = document.documentElement;
  effect(() => {
    const chosen = theme.value === "system" ? null : theme.value;
    if (chosen) root.dataset.theme = chosen; else delete root.dataset.theme;
    device.set(THEME_KEY, chosen);
    const shown = chosen ?? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
    for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) meta.content = BAR[shown];
  });
  effect(() => {
    root.toggleAttribute("data-pinch-zoom", pinchZoom.value);
    device.set(ZOOM_KEY, pinchZoom.value ? "true" : null);
  });
}
