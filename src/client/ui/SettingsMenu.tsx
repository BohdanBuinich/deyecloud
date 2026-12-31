import { useLayoutEffect, useRef, useState } from "preact/hooks";
import { availableLocales, localeSettings } from "../../shared/locales/config";
import { pinchZoom, theme, type Theme } from "../state/appearance";
import { useI18n } from "../i18n/useI18n";
import { Icon, type IconName } from "./Icon";

const THEMES: [Theme, IconName][] = [
  ["system", "split"],
  ["light", "sun"],
  ["dark", "moon"],
];

/** The menu of this device's preferences: theme, language, pinch zoom. */
export function SettingsMenu() {
  const { t, locale, setLocale } = useI18n();
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    if (!open) return;
    const items = () => [
      ...(wrap.current?.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"], [role="menuitemcheckbox"]') ?? []),
    ];
    const onDown = (e: PointerEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        btn.current?.focus();
        return;
      }
      if (e.key === "Tab") {
        setOpen(false);
        return;
      }
      const list = items(),
        i = list.indexOf(document.activeElement as HTMLButtonElement);
      const next = {
        ArrowDown: (i + 1) % list.length,
        ArrowUp: (i - 1 + list.length) % list.length,
        Home: 0,
        End: list.length - 1,
      }[e.key];
      if (next != null && list.length) {
        e.preventDefault();
        list[next].focus();
      }
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    items()
      .find((b) => b.getAttribute("aria-checked") === "true")
      ?.focus();
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const close = () => {
    setOpen(false);
    btn.current?.focus();
  };
  return (
    <div ref={wrap} className="menu-anchor">
      <button
        ref={btn}
        type="button"
        className="icon-btn round"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t("app.settings")}
        onClick={() => setOpen((v) => !v)}
      >
        <Icon name="gear" />
      </button>
      {open && (
        <div className="menu" role="menu" aria-label={t("app.settings")}>
          <div role="group" aria-label={t("app.theme")}>
            <p className="menu-heading" aria-hidden="true">
              {t("app.theme")}
            </p>
            {THEMES.map(([k, ic]) => (
              <button
                key={k}
                type="button"
                role="menuitemradio"
                tabIndex={-1}
                aria-checked={k === theme.value}
                onClick={() => {
                  theme.value = k;
                  close();
                }}
              >
                <Icon name={ic} />
                <span>{t(`theme.${k}`)}</span>
                {k === theme.value && <Icon name="check" className="menu-check" />}
              </button>
            ))}
          </div>
          <div role="group" aria-label={t("app.language")}>
            <p className="menu-heading" aria-hidden="true">
              {t("app.language")}
            </p>
            {availableLocales.map((k) => (
              <button
                key={k}
                type="button"
                role="menuitemradio"
                tabIndex={-1}
                aria-checked={k === locale}
                onClick={() => {
                  setLocale(k);
                  close();
                }}
              >
                <span lang={k}>{localeSettings[k].name}</span>
                {k === locale && <Icon name="check" className="menu-check" />}
              </button>
            ))}
          </div>
          {navigator.maxTouchPoints > 0 && (
            <div role="group">
              <button
                type="button"
                role="menuitemcheckbox"
                tabIndex={-1}
                aria-checked={pinchZoom.value}
                onClick={() => {
                  pinchZoom.value = !pinchZoom.value;
                }}
              >
                <span>{t("app.pinchZoom")}</span>
                <span className="switch" aria-hidden="true" />
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
