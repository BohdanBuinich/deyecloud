import { useI18n } from "./i18n/Locale";
import { shellCatalog } from "../shared/locales/shell";
/* App shell: the bar (building, freshness, theme), the navigation, the screen. The
   navigation is one element: a bottom tab bar on phones, a segmented control in the
   bar on wide screens (CSS decides). */
import { useEffect, useState } from "react";
import { getSettings, type Settings } from "./api/endpoints";
import { TABS, useRoute, type Tab } from "./app/router";
import { useSession } from "./app/session";
import { useStation } from "./station/useStation";
import { useNow } from "./ui/hooks";
import { Icon } from "./ui/Icon";
import { LoadingCard, Notice } from "./ui/States";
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
  const auth = useSession();
  const b = useStation(now);
  const offline = b.conn === "offline";
  const s = b.state;

  // The tariff for the History screen: operator-only setting.
  const [settings, setSettings] = useState<Settings | null>(null);
  useEffect(() => {
    if (!auth.operator) return;
    let alive = true;
    getSettings().then((x) => { if (alive) setSettings(x); }).catch(() => {});
    return () => { alive = false; };
  }, [auth.operator]);

  const name = b.status?.station.name ?? shellCatalog[locale].app.name;
  const address = b.status?.station.address?.replace(/,\s+(\S{1,6})$/, ",\u00a0$1");
  const label = msg(TABS.find((t) => t.id === tab)!.label);
  useEffect(() => { document.title = `${label} · ${name}`; }, [label, name]);

  const refresh = async () => {
    if (b.refreshing) return;
    const r = await b.refresh();
    toast(r === "failed" ? "app.offlineToast" : r === "new" ? "app.refreshed" : "app.noNewReadings", { tone: r === "failed" ? "low" : "ok" });
  };
  const logout = async () => {
    try { await auth.logout(); toast("auth.signedOut"); go("now"); } catch { toast("auth.signOutFailed", { tone: "low" }); }
  };

  const age = s.observedAt != null ? Math.max(0, Math.round((now - s.observedAt) / 60)) : null;
  const old = s.kind === "stale" || offline;
  const fresh = b.refreshing ? msg("app.refreshing") : age == null ? null : old ? dur(age) : age <= 1 ? msg("app.justNow") : msg("app.minutesShort", { minutes: age });
  const freshSuffix = !b.refreshing && age != null && (old || age > 1) ? msg("app.ago") : "";

  const badge = (t: Tab) => {
    if (t !== "inverter") return null;
    if (!auth.operator) return <span className="nav-badge" data-kind="lock"><Icon name="lockSolid" /></span>;
    return s.kind === "live" && s.alerts ? <span className="nav-badge" data-tone={s.fault ? "low" : "batt"}>{s.alerts}</span> : null;
  };

  // Building data never waits for the session; only the Inverter tab does.
  const needsPin = tab === "inverter" && !auth.operator;
  const pending = b.status ? null : offline ? "offline" : b.conn === "connecting" ? "connecting" : null;
  const screen = tab === "inverter" && !auth.session ? <LoadingCard height={420} />
    : needsPin ? <PinScreen onDone={(x) => { auth.signedIn(x); toast("auth.signedIn"); }} onCancel={() => go("now")} />
    : tab === "inverter" ? <InverterScreen now={now} onLogout={() => void logout()} onSettings={(x) => setSettings(x)} />
    : tab === "history" ? <HistoryScreen now={now} rate={auth.operator ? settings?.rate ?? null : null} today={b.day} />
    : <NowScreen s={s} now={now} pending={pending} onRetry={b.retryNow} day={b.day} />;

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
              aria-label={t.id === "inverter" && !auth.operator ? msg("auth.pinRequired", { tab: msg(t.label) }) : undefined} onClick={() => go(t.id)}>
              <span className="nav-icon"><Icon name={t.icon} />{badge(t.id)}</span>
              <span className="nav-label">{msg(t.label)}</span>
            </button>
          ))}
        </nav>
        <div className="appbar-tools">
          {fresh && (
            <button type="button" className="fresh" data-old={old} aria-label={msg("app.refreshA11y", { age: fresh, suffix: freshSuffix })} onClick={() => void refresh()}>
              {b.refreshing ? <span className="spinner" aria-hidden="true" /> : <span className="fresh-dot" aria-hidden="true" />}
              <span>{fresh}<span className="fresh-suffix">{freshSuffix}</span></span>
            </button>
          )}
          <ThemeMenu />
        </div>
      </header>
      <main className="screen" key={tab}>
        {offline && b.status && tab !== "inverter" && (
          <Notice tone="stale" icon="offline" role="status"><b>{msg("app.offline")}</b>{msg("app.offlineCached")}</Notice>
        )}
        {screen}
      </main>
      <ToastRegion />
    </div>
  );
}
