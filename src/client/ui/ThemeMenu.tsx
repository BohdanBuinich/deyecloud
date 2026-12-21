import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { availableLocales, localeSettings } from "../../shared/locales/config";
import { useI18n } from "../i18n/Locale";
import { Icon, type IconName } from "./Icon";

export type Theme = "system" | "light" | "dark";
const KEY = "deye_theme";
const ZOOM_KEY = "deye_pinch_zoom";
const THEMES: [Theme, IconName][] = [["system", "split"], ["light", "sun"], ["dark", "moon"]];
const BAR = { light: "#f3f1ec", dark: "#0b0d10" };

function readTheme(): Theme {
  try { const t = localStorage.getItem(KEY); return t === "light" || t === "dark" ? t : "system"; } catch { return "system"; }
}

function readPinchZoom(): boolean {
  try { return localStorage.getItem(ZOOM_KEY) === "true"; } catch { return false; }
}

function applyTheme(t: Theme) {
  const root = document.documentElement;
  if (t === "system") delete root.dataset.theme; else root.dataset.theme = t;
  try { if (t === "system") localStorage.removeItem(KEY); else localStorage.setItem(KEY, t); } catch { /* private mode */ }
  // The browser bar follows the app, not only the OS.
  const dark = t === "dark" || (t === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  for (const m of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) m.content = dark ? BAR.dark : BAR.light;
}

export function ThemeMenu() {
  const { t, locale, setLocale } = useI18n();
  const [theme, setTheme] = useState<Theme>(readTheme);
  const [pinchZoom, setPinchZoom] = useState(readPinchZoom);
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);

  useEffect(() => { applyTheme(theme); }, [theme]);
  useEffect(() => {
    document.documentElement.toggleAttribute("data-pinch-zoom", pinchZoom);
    try {
      if (pinchZoom) localStorage.setItem(ZOOM_KEY, "true"); else localStorage.removeItem(ZOOM_KEY);
    } catch { /* Keep the current preference when storage is unavailable. */ }
  }, [pinchZoom]);

  useLayoutEffect(() => {
    if (!open) return;
    const items = () => [...(wrap.current?.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"], [role="menuitemcheckbox"]') ?? [])];
    const onDown = (e: PointerEvent) => { if (!wrap.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { setOpen(false); btn.current?.focus(); return; }
      if (e.key === "Tab") { setOpen(false); return; }
      const list = items(), i = list.indexOf(document.activeElement as HTMLButtonElement);
      const next = { ArrowDown: (i + 1) % list.length, ArrowUp: (i - 1 + list.length) % list.length, Home: 0, End: list.length - 1 }[e.key];
      if (next != null && list.length) { e.preventDefault(); list[next].focus(); }
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    items().find((b) => b.getAttribute("aria-checked") === "true")?.focus();
    return () => { document.removeEventListener("pointerdown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open]);

  const [, icon] = THEMES.find(([k]) => k === theme)!;
  const close = () => { setOpen(false); btn.current?.focus(); };
  return (
    <div ref={wrap} className="menu-anchor">
      <button ref={btn} type="button" className="icon-btn round" aria-haspopup="menu" aria-expanded={open} aria-label={t("app.settings")} onClick={() => setOpen((v) => !v)}>
        <Icon name={icon} />
      </button>
      {open && (
        <div className="menu" role="menu" aria-label={t("app.settings")}>
          <div role="group" aria-label={t("app.theme")}>
            <p className="menu-heading" aria-hidden="true">{t("app.theme")}</p>
            {THEMES.map(([k, ic]) => (
              <button key={k} type="button" role="menuitemradio" tabIndex={-1} aria-checked={k === theme}
                onClick={() => { setTheme(k); close(); }}>
                <Icon name={ic} /><span>{t(`theme.${k}`)}</span>{k === theme && <Icon name="check" className="menu-check" />}
              </button>
            ))}
          </div>
          <div role="group" aria-label={t("app.language")}>
            <p className="menu-heading" aria-hidden="true">{t("app.language")}</p>
            {availableLocales.map((k) => (
              <button key={k} type="button" role="menuitemradio" tabIndex={-1} aria-checked={k === locale}
                onClick={() => { setLocale(k); close(); }}>
                <span lang={k}>{localeSettings[k].name}</span>{k === locale && <Icon name="check" className="menu-check" />}
              </button>
            ))}
          </div>
          {navigator.maxTouchPoints > 0 && (
            <button className="menu-option" type="button" role="menuitemcheckbox" tabIndex={-1} aria-checked={pinchZoom}
              onClick={() => { setPinchZoom((allowed) => !allowed); close(); }}>
              <span>{t("app.pinchZoom")}</span>{pinchZoom && <Icon name="check" className="menu-check" />}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
