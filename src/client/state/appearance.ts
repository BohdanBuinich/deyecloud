/* How the app looks on this device: the colour theme, and whether the page may be zoomed.
   index.html sets the saved theme before the first paint and starts without zoom; this
   keeps both current. */
import { effect, signal } from "@preact/signals";
import { BAR_COLOUR, STORAGE_KEYS, viewport } from "../../shared/page";
import { device } from "../app/storage";

export type Theme = "system" | "light" | "dark";

function savedTheme(): Theme {
  const saved = device.get(STORAGE_KEYS.theme);
  return saved === "light" || saved === "dark" ? saved : "system";
}

export const theme = signal<Theme>(savedTheme());
export const pinchZoom = signal(device.get(STORAGE_KEYS.pinchZoom) === "true");

/** Applies both now and at every change. */
export function installAppearance(): void {
  const root = document.documentElement,
    view = visualViewport!;
  // iOS keeps a zoomed page zoomed when zoom is turned off: it can still be pinched back, and then stays.
  const zoomedIn = signal(false);
  const measure = () => {
    zoomedIn.value = view.scale > 1.01;
  };
  measure();
  view.addEventListener("resize", measure);
  effect(() => {
    const chosen = theme.value === "system" ? null : theme.value;
    if (chosen) root.dataset.theme = chosen;
    else delete root.dataset.theme;
    device.set(STORAGE_KEYS.theme, chosen);
    const shown = chosen ?? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
    // The browser's bar follows the app, not only the system.
    for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]'))
      meta.content = BAR_COLOUR[shown];
  });
  effect(() => {
    // The gestures are up to the styles (touch-action), the scale to the viewport.
    const allowed = pinchZoom.value || zoomedIn.value;
    root.toggleAttribute("data-pinch-zoom", allowed);
    document.querySelector<HTMLMetaElement>('meta[name="viewport"]')!.content = viewport(allowed);
  });
  effect(() => {
    device.set(STORAGE_KEYS.pinchZoom, pinchZoom.value ? "true" : null);
  });
}
