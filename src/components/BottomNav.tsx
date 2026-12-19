import type { ReactNode } from "react";
import { NavHome, NavToday, NavWeather, NavHistory } from "../lib/icons";
import { haptic } from "../lib/haptics";
import type { View } from "../App";
import { shellCopy } from "../lib/locale";

const items: { k: View; label: string; Icon: (p: { className?: string }) => ReactNode }[] = [
  { k: "home", label: shellCopy.nav.home, Icon: NavHome },
  { k: "today", label: shellCopy.nav.today, Icon: NavToday },
  { k: "weather", label: shellCopy.nav.weather, Icon: NavWeather },
  { k: "history", label: shellCopy.nav.history, Icon: NavHistory },
];

/* Floating liquid-glass tab bar (iOS 26). Labels stay at 12px for older eyes. */
export function BottomNav({ view, onGo, resident = false }: { view: View; onGo: (v: View) => void; resident?: boolean }) {
  const tabs = resident ? items.filter(({ k }) => k === "home" || k === "history") : items;
  return (
    <nav className="ios-tabs" aria-label={shellCopy.nav.label}>
      {tabs.map((it) => {
        const active = view === it.k;
        return (
          <button key={it.k} className={active ? "on" : ""} onClick={() => { haptic(); onGo(it.k); }} aria-label={it.label} aria-current={active ? "page" : undefined}>
            <it.Icon className="w-[25px] h-[25px]" />
            {it.label}
          </button>
        );
      })}
    </nav>
  );
}
