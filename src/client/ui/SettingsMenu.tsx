import type { ComponentChildren } from "preact";
import { useLayoutEffect, useRef, useState } from "preact/hooks";
import { availableLocales, localeSettings } from "../../shared/locales/config";
import { useI18n } from "../i18n/useI18n";
import { pinchZoom, theme, type Theme } from "../state/appearance";
import { Icon, type IconName } from "./Icon";

const THEME_ICONS: Record<Theme, IconName> = { system: "split", light: "sun", dark: "moon" };
const THEMES = Object.keys(THEME_ICONS) as Theme[];

/** One of a few options, under its heading. */
function Choice<T extends string>({
  label,
  options,
  chosen,
  onChoose,
  children,
}: {
  label: string;
  options: readonly T[];
  chosen: T;
  onChoose: (option: T) => void;
  children: (option: T) => ComponentChildren;
}) {
  return (
    <div role="group" aria-label={label}>
      <p className="menu-heading" aria-hidden="true">
        {label}
      </p>
      {options.map((option) => (
        <button
          key={option}
          type="button"
          role="menuitemradio"
          tabIndex={-1}
          aria-checked={option === chosen}
          onClick={() => onChoose(option)}
        >
          {children(option)}
          {option === chosen && <Icon name="check" className="menu-check" />}
        </button>
      ))}
    </div>
  );
}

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
          <Choice
            label={t("app.theme")}
            options={THEMES}
            chosen={theme.value}
            onChoose={(next) => {
              theme.value = next;
              close();
            }}
          >
            {(option) => (
              <>
                <Icon name={THEME_ICONS[option]} />
                <span>{t(`theme.${option}`)}</span>
              </>
            )}
          </Choice>
          <Choice
            label={t("app.language")}
            options={availableLocales}
            chosen={locale}
            onChoose={(next) => {
              setLocale(next);
              close();
            }}
          >
            {(option) => <span lang={option}>{localeSettings[option].name}</span>}
          </Choice>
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
