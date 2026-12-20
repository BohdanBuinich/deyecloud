import { useI18n } from "./i18n/Locale";
import { shellCatalog } from "../shared/locales/shell";
/* App shell: the bar (building, freshness, theme), the navigation, the screen. The
   navigation is one element: a bottom tab bar on phones, a segmented control in the
   bar on wide screens (CSS decides). */
import { useEffect, useState } from "react";
import { getSettings, type Settings } from "./api/endpoints";
import { TABS, useRoute, type Tab } from "./app/router";
import { postLogout } from "./api/endpoints";
import { nowState } from "./domain/now";
import { role, setRole } from "./state/session";
import { startStation, station } from "./state/station";
import { useSignalValue } from "./ui/useSignalValue";
import { useNow } from "./ui/hooks";
import { Icon } from "./ui/Icon";
import { Notice } from "./ui/States";
import { ThemeMenu } from "./ui/ThemeMenu";
import { ToastProvider, ToastRegion, useToast } from "./ui/Toast";
import { HistoryScreen } from "./features/history/HistoryScreen";
import { InverterScreen } from "./features/inverter/InverterScreen";
import { NowScreen } from "./features/now/NowScreen";
import { PinScreen } from "./features/pin/PinScreen";

export default function App() {
  return <ToastProvider><Shell /></ToastProvider>;
}

function Shell() {
  const { t: msg, locale, format: { dur } } = useI18n();
  const toast = useToast();
  const now = useNow(30_000);
  const [tab, go] = useRoute();
  const operator = useSignalValue(role) === "operator";
  const status = useSignalValue(station.status), day = useSignalValue(station.day), conn = useSignalValue(station.conn);
  const [refreshing, setRefreshing] = useState(false);
  useEffect(startStation, []);
  const offline = conn === "offline";
  const s = nowState(status, now);

  // The tariff for the History screen: operator-only setting.
  const [settings, setSettings] = useState<Settings | null>(null);
  useEffect(() => {
    if (!operator) return;
    let alive = true;
    getSettings().then((x) => { if (alive) setSettings(x); }).catch(() => {});
    return () => { alive = false; };
  }, [operator]);

  const name = status?.station.name ?? shellCatalog[locale].app.name;
  const address = status?.station.address?.replace(/,\s+(\S{1,6})$/, ",\u00a0$1");
  const label = msg(TABS.find((t) => t.id === tab)!.label);
  useEffect(() => { document.title = `${label} · ${name}`; }, [label, name]);

  const refresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    const r = await station.refresh().finally(() => setRefreshing(false));
    toast(r === "failed" ? "app.offlineToast" : r === "new" ? "app.refreshed" : "app.noNewReadings", { tone: r === "failed" ? "low" : "ok" });
  };
  const logout = async () => {
    try { await postLogout(); setRole("public"); toast("auth.signedOut"); go("now"); } catch { toast("auth.signOutFailed", { tone: "low" }); }
  };

  const age = s.observedAt != null ? Math.max(0, Math.round((now - s.observedAt) / 60)) : null;
  const old = s.kind === "stale" || offline;
  const fresh = refreshing ? msg("app.refreshing") : age == null ? null : old ? dur(age) : age <= 1 ? msg("app.justNow") : msg("app.minutesShort", { minutes: age });
  const freshSuffix = !refreshing && age != null && (old || age > 1) ? msg("app.ago") : "";

  const badge = (t: Tab) => {
    if (t !== "inverter") return null;
    if (!operator) return <span className="nav-badge" data-kind="lock"><Icon name="lockSolid" /></span>;
    return s.kind === "live" && s.alerts ? <span className="nav-badge" data-tone={s.fault ? "low" : "batt"}>{s.alerts}</span> : null;
  };

  // Building data never waits for the session; only the Inverter tab does.
  const needsPin = tab === "inverter" && !operator;
  const pending = status ? null : offline ? "offline" : conn === "connecting" ? "connecting" : null;
  const screen = needsPin ? <PinScreen onDone={() => { setRole("operator"); toast("auth.signedIn"); }} onCancel={() => go("now")} />
    : tab === "inverter" ? <InverterScreen now={now} onLogout={() => void logout()} onSettings={(x) => setSettings(x)} />
    : tab === "history" ? <HistoryScreen now={now} rate={operator ? settings?.rate ?? null : null} today={day} />
    : <NowScreen s={s} now={now} pending={pending} onRetry={() => station.retryNow()} day={day} />;

  return (
    <div className="app">
      <header className="appbar">
        <div className="brand">
          <span className="brand-mark"><Icon name="logo" /></span>
          <div className="brand-text">
            <b role="heading" aria-level={1}>{name}</b>
            {address && <small>{address}</small>}
          </div>
        </div>
        <nav className="nav" aria-label={msg("app.navigation")}>
          {TABS.map((t) => (
            <button key={t.id} type="button" aria-current={tab === t.id ? "page" : undefined}
              aria-label={t.id === "inverter" && !operator ? msg("auth.pinRequired", { tab: msg(t.label) }) : undefined} onClick={() => go(t.id)}>
              <span className="nav-icon"><Icon name={t.icon} />{badge(t.id)}</span>
              <span className="nav-label">{msg(t.label)}</span>
            </button>
          ))}
        </nav>
        <div className="appbar-tools">
          {fresh && (
            <button type="button" className="fresh" data-old={old} aria-label={msg("app.refreshA11y", { age: fresh, suffix: freshSuffix })} onClick={() => void refresh()}>
              {refreshing ? <span className="spinner" aria-hidden="true" /> : <span className="fresh-dot" aria-hidden="true" />}
              <span>{fresh}<span className="fresh-suffix">{freshSuffix}</span></span>
            </button>
          )}
          <ThemeMenu />
        </div>
      </header>
      <main className="screen" key={tab}>
        {offline && status && tab !== "inverter" && (
          <Notice tone="stale" icon="offline" role="status"><b>{msg("app.offline")}</b>{msg("app.offlineCached")}</Notice>
        )}
        {screen}
      </main>
      <ToastRegion />
    </div>
  );
}
