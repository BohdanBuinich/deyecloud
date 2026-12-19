import { useCallback, useEffect, useRef, useState } from "react";
import { SIGNED_OUT, getSession, getStation, getStations, getLatest, getWeather, getHealth, getBuildingReading, postLogout, type Health, type Latest, type Weather, type Station, type Session } from "./lib/api";
import { PinGate } from "./components/PinGate";
import { Splash } from "./components/Splash";
import { Header } from "./components/Header";
import { BottomNav } from "./components/BottomNav";
import { BuildingHomeView } from "./components/BuildingHomeView";
import { TodayView } from "./components/TodayView";
import { WeatherView } from "./components/WeatherView";
import { HistoryView } from "./components/HistoryView";
import { DeviceView } from "./components/DeviceView";
import { DevPanel } from "./components/DevPanel";
import { PullToRefresh } from "./components/PullToRefresh";
import { InstallPrompt } from "./components/InstallPrompt";
import { scenarioByKey } from "./lib/scenarios";
import { useSmartPoll } from "./lib/usePoll";
import { APP_NAME, REPO_URL } from "./lib/brand";
import { STALE_AFTER_MIN } from "./lib/config";
import { shellCopy as copy } from "./lib/locale";
import { formatBuildingTime, getBuildingStatus, type BuildingReading } from "./lib/buildingStatus";
import { isObservationTimeValid } from "./lib/freeze";

export type View = "home" | "today" | "weather" | "device" | "history";

/** Standard "can't reach the system" banner — shown when the live fetch fails;
 *  last-known data stays on screen behind it and the app keeps retrying. */
function OfflineBanner({ time, onRetry }: { time: string | null; onRetry: () => void }) {
  return (
    <div className="mb-4 flex items-center gap-3 rounded-2xl border border-warn/25 bg-warn/10 px-4 py-3">
      <span className="grid place-items-center w-9 h-9 rounded-full bg-warn/15 text-warn shrink-0">
        <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" /><path d="M12 9v4M12 17h.01" />
        </svg>
      </span>
      <div className="min-w-0 flex-1">
        <div className="text-[15px] font-bold text-title leading-tight">{copy.status.offline}</div>
        <div className="text-[13px] text-body mt-0.5">
          {time ? copy.status.offlineWithData(time) : copy.status.offlineNoData}
        </div>
      </div>
      <button onClick={onRetry} className="shrink-0 h-9 px-3.5 rounded-xl bg-warn text-white text-[14px] font-bold active:scale-95 transition-transform">{copy.retry}</button>
    </div>
  );
}

/** Reachable, but the data itself has stopped moving — collector down, inverter
 *  offline, or Deye login failing. Says which, from the public health probe. */
function StaleBanner({ ageMin, health }: { ageMin: number | null; health: Health | null }) {
  const cronDown = health && !health.cronHealthy;
  const title = ageMin == null ? copy.status.observationUnavailable : cronDown ? copy.status.collectorStopped : copy.status.inverterSilent;
  let why = ageMin == null ? null : cronDown ? copy.status.collectorHint : copy.status.inverterHint;
  if (health?.deyeLogin && !health.deyeLogin.ok) {
    why = copy.status.deyeLogin;
  } else if (health?.lastPollError) {
    why = copy.status.pollError;
  }
  return (
    <div className="mb-4 flex items-center gap-3 rounded-2xl border border-warn/25 bg-warn/10 px-4 py-3">
      <span className="grid place-items-center w-9 h-9 rounded-full bg-warn/15 text-warn shrink-0">
        <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" />
        </svg>
      </span>
      <div className="min-w-0 flex-1">
        <div className="text-[15px] font-bold text-title leading-tight">{title}{ageMin != null && ` · ${copy.status.age(ageMin)}`}</div>
        {why && <div className="text-[13px] text-body mt-0.5 break-words">{why}</div>}
      </div>
    </div>
  );
}

// iOS large titles per tab (the page itself no longer repeats them)
const VIEW_TITLE: Partial<Record<View, string>> = copy.nav;

const VIEWS: View[] = ["home", "today", "weather", "device", "history"];
function viewFromPath(): View {
  const p = location.pathname.replace(/^\/+/, "");
  return (VIEWS.includes(p as View) ? p : "home") as View;
}

function clearLegacyCache() {
  try {
    localStorage.removeItem("deye_was_authed");
    localStorage.removeItem("deye_cache");
    localStorage.removeItem("deye_settings");
  } catch {}
}

export default function App() {
  const [authed, setAuthed] = useState<boolean | null>(null);
  const [access, setAccess] = useState<Session | null>(null);
  const building = access?.building === true;
  const resident = building && access?.role !== "operator";
  const canView = building || authed === true;
  const [operatorLogin, setOperatorLogin] = useState(false);
  const [selectedView, setViewState] = useState<View>(viewFromPath());
  const view = resident && selectedView !== "history" ? "home" : selectedView;
  const [devMode] = useState(() => {
    try {
      const q = new URLSearchParams(location.search);
      // ?dev=0 / ?nodev → leave test mode (escape hatch for phones with no devtools).
      if (q.get("dev") === "0" || q.has("nodev")) { localStorage.removeItem("deye_dev"); return false; }
      if (q.has("dev") || q.has("sim")) localStorage.setItem("deye_dev", "1");
      return localStorage.getItem("deye_dev") === "1";
    } catch { return false; }
  });
  const [sim, setSim] = useState<string | null>(() => {
    try { return new URLSearchParams(location.search).get("sim"); } catch { return null; }
  });
  // Bumped by the test panel's "preview install banner" button — each tap remounts
  // InstallPrompt (forced open) so it can be re-previewed without leaving test mode.
  const [installPreviewTick, setInstallPreviewTick] = useState(0);
  const go = useCallback((v: View) => {
    setViewState((cur) => { if (v !== cur) history.pushState(null, "", "/" + v); return v; });
  }, []);
  const [latest, setLatest] = useState<Latest | null>(null);
  const [weather, setWeather] = useState<Weather | null>(null);
  const [station, setStation] = useState<Station | null>(null);
  const [stations, setStations] = useState<Station[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(() => {
    try { const v = localStorage.getItem("deye_station"); return v ? Number(v) : null; } catch { return null; }
  });
  const [offline, setOffline] = useState(false);
  const [buildingReading, setBuildingReading] = useState<BuildingReading | null>();
  const [buildingOffline, setBuildingOffline] = useState(false);
  const [logoutFailed, setLogoutFailed] = useState(false);
  // Stale = reachable but not moving. Age from the inverter's own timestamp; the
  // health probe (public, cheap) is fetched only while stale, to explain why.
  const [health, setHealth] = useState<Health | null>(null);
  const now = Date.now() / 1000;
  const latestObservedAt = isObservationTimeValid(latest?.observedAt, now) ? latest.observedAt : null;
  const staleMin = latestObservedAt == null ? null : Math.floor((now - latestObservedAt) / 60);
  const stale = !!latest && !offline && (staleMin == null || staleMin >= STALE_AFTER_MIN);
  useEffect(() => {
    if (!stale) { setHealth(null); return; }
    let live = true;
    getHealth().then((h) => { if (live) setHealth(h); }).catch(() => {});
    return () => { live = false; };
  }, [stale, latestObservedAt]);
  const active = stations.find((s) => s.id === selectedId) || station; // selected (or default) station
  // The cron/D1 history (totals, calibration, weather) describes the PRIMARY
  // station only — the one /api/station reports. Forecast calibration must not
  // leak onto a sibling station of a multi-station account.
  // Fail CLOSED while the primary's identity is unknown: on a multi-station
  // account with /api/station still loading (or failed), a selected sibling must
  // not receive primary calibration just because we can't compare ids yet.
  const isPrimaryStation = !active || (station ? String(active.id) === String(station.id) : stations.length <= 1);
  const simulation = !building ? sim : null;
  const shownLatest = simulation ? scenarioByKey(simulation)?.latest ?? latest : latest;
  const [spinning, setSpinning] = useState(false);
  const [splashDone, setSplashDone] = useState(() => {
    try { return sessionStorage.getItem("deye_splash") === "1"; } catch { return false; }
  });
  useEffect(() => {
    if (splashDone) return;
    const t = setTimeout(() => { setSplashDone(true); try { sessionStorage.setItem("deye_splash", "1"); } catch {} }, 1100);
    return () => clearTimeout(t);
  }, [splashDone]);

  // Station id sent to the data API — only for multi-station accounts; single
  // station sends nothing so the server keeps its default-station behaviour.
  const stationParamRef = useRef<number | undefined>(undefined);
  useEffect(() => { stationParamRef.current = stations.length > 1 ? (selectedId ?? undefined) : undefined; }, [stations, selectedId]);


  // Bumped on sign-out: any session check or data request started before it is stale and
  // must not write state, the stored readings or the "signed in" flag back.
  const authGenRef = useRef(0);
  useEffect(() => {
    clearLegacyCache();
    const out = () => {
      authGenRef.current++;
      pendingRef.current = null;
      setLatest(null); setWeather(null);
      setAccess((current) => current?.building ? { authed: true, role: "public", building: true } : null);
      setBuildingReading(undefined); setBuildingOffline(false);
      setOperatorLogin(false);
      setStations([]); setStation(null); setHealth(null);
      setLogoutFailed(false);
      setAuthed(false);
    };
    const gen = authGenRef.current;
    getSession().then((s) => {
      if (gen !== authGenRef.current) return;
      setAccess(s);
      setAuthed(s.authed);
    }).catch(() => { if (gen === authGenRef.current) setAuthed(false); });
    window.addEventListener(SIGNED_OUT, out);
    return () => window.removeEventListener(SIGNED_OUT, out);
  }, []);

  useEffect(() => {
    const onPop = () => setViewState(viewFromPath());
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  // One request at a time; a refresh asked for meanwhile (e.g. the station just resolved) runs
  // right after instead of being dropped. A reply for a station that is no longer selected, or
  // from before a sign-out, is discarded.
  // Both are tagged with the sign-in generation: a request left over from before a sign-out
  // neither blocks nor drains the queue of the new session.
  const inFlightRef = useRef<{ gen: number } | null>(null);
  const pendingRef = useRef<{ gen: number; spin: boolean } | null>(null);
  const refresh = useCallback(async (spin: boolean): Promise<void> => {
    const gen = authGenRef.current, station = stationParamRef.current;
    if (inFlightRef.current && inFlightRef.current.gen === gen) {
      const p = pendingRef.current;
      pendingRef.current = { gen, spin: (p && p.gen === gen && p.spin) || spin };
      return;
    }
    const me = { gen };
    inFlightRef.current = me;
    if (spin) setSpinning(true);
    try {
      const [l, w, b] = await Promise.all([
        resident ? null : getLatest(station).catch(() => null),
        resident ? null : getWeather().catch(() => null),
        building ? getBuildingReading().catch(() => null) : null,
      ]);
      if (gen !== authGenRef.current || station !== stationParamRef.current) return;
      const okLatest = !!(l && !l.error);
      const okBuilding = b != null && "reading" in b;
      if (okLatest) setLatest(l);
      if (w && !w.error) setWeather(w);
      if (okBuilding) setBuildingReading(b.reading);
      if (building) setBuildingOffline(!okBuilding);
      setOffline(resident ? !okBuilding : !okLatest);
    } finally {
      if (inFlightRef.current === me) inFlightRef.current = null;
      if (spin) setTimeout(() => setSpinning(false), 500);
      const p = pendingRef.current;
      if (p && p.gen !== authGenRef.current) pendingRef.current = null; // queued before a sign-out
      else if (p && !inFlightRef.current) { pendingRef.current = null; void refreshRef.current(p.spin); }
    }
  }, [building, resident]);
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;

  // Manual refresh (header button): a visible 60s cooldown so it can't be
  // spammed — upstream data only changes every ~5 min anyway.
  const cooldownUntilRef = useRef(0);
  const [cooldownLeft, setCooldownLeft] = useState(0);
  useEffect(() => {
    if (cooldownLeft <= 0) return;
    const id = setInterval(() => {
      setCooldownLeft(Math.max(0, Math.ceil((cooldownUntilRef.current - Date.now()) / 1000)));
    }, 500);
    return () => clearInterval(id);
  }, [cooldownLeft]);
  const manualRefresh = useCallback(() => {
    if (Date.now() < cooldownUntilRef.current) return;
    cooldownUntilRef.current = Date.now() + 60000;
    setCooldownLeft(60);
    refresh(true);
  }, [refresh]);

  // Pull-to-refresh: always feels responsive, but silently throttles the live
  // fetch (≥12s apart) so repeated dragging can't hammer the upstream API.
  const pullAtRef = useRef(0);
  const pullRefresh = useCallback(async () => {
    const now = Date.now();
    if (now - pullAtRef.current < 12000) { await new Promise((r) => setTimeout(r, 450)); return; }
    pullAtRef.current = now;
    await refresh(true);
  }, [refresh]);

  useEffect(() => {
    if (!canView) return;
    const gen = authGenRef.current;
    if (!resident) getStation().then((s) => { if (gen === authGenRef.current) setStation(s); }).catch(() => {});
    refresh(true);
  }, [canView, refresh, resident]);

  // Smart poll: refresh every 60s while visible (20s while offline so it recovers
  // promptly), pause when the tab is hidden, and refresh instantly on return —
  // realtime feel without burning the free-tier quota in the background.
  useSmartPoll(() => refresh(false), offline || buildingOffline ? 20000 : 60000, canView);

  // Discover stations; resolve the active selection (persisted, else first).
  useEffect(() => {
    if (!canView || resident) return;
    const gen = authGenRef.current;
    getStations().then((list) => {
      if (gen !== authGenRef.current || !Array.isArray(list) || !list.length) return;
      setStations(list);
      setSelectedId((cur) => (cur != null && list.some((s) => s.id === cur)) ? cur : (list[0]?.id ?? null));
    }).catch(() => {});
  }, [canView, resident]);

  const switchStation = useCallback((id: number) => {
    setSelectedId(id);
    try { localStorage.setItem("deye_station", String(id)); } catch {}
    setLatest(null); // clear the previous station's numbers while the new ones load
  }, []);

  // (Re)load realtime when the active station resolves or changes (multi-station only).
  useEffect(() => {
    if (!canView || selectedId == null || stations.length <= 1) return;
    stationParamRef.current = selectedId;
    refresh(true);
  }, [selectedId, stations.length, canView, refresh]);

  if (!splashDone || authed === null) {
    return <Splash />;
  }
  if (!canView || operatorLogin) {
    return <PinGate
      onCancel={building ? () => setOperatorLogin(false) : undefined}
      onOk={(session) => { authGenRef.current++; setAccess(session); setOperatorLogin(false); setAuthed(true); }}
    />;
  }

  const buildingHome = building && view === "home";
  const isOffline = buildingHome ? buildingOffline : offline;
  const reading = buildingHome ? buildingReading ?? null : shownLatest;
  const observedAt = buildingHome ? getBuildingStatus(reading, now).observedAt : latestObservedAt;
  const offlineTime = observedAt == null ? null : formatBuildingTime(observedAt);

  return (
    <>
      <PullToRefresh onRefresh={pullRefresh}>
      <div className="max-w-[480px] mx-auto min-h-full">
        {view !== "device" && <Header title={VIEW_TITLE[view] ?? ""} stationName={resident ? undefined : active?.name} stations={resident ? undefined : stations} selectedId={selectedId} onSwitch={switchStation} onRefresh={manualRefresh} spinning={spinning} cooldown={cooldownLeft} />}
        <div className={`px-4 pb-[calc(100px+env(safe-area-inset-bottom))] min-h-[70vh] ${view === "device" ? "pt-[calc(12px+env(safe-area-inset-top))]" : "pt-3"}`}>
          {isOffline && !simulation && <OfflineBanner time={offlineTime} onRetry={() => refresh(true)} />}
          {stale && !simulation && view !== "home" && <StaleBanner ageMin={staleMin} health={health} />}
          <div key={view} className="view-anim">
            {view === "home" && <BuildingHomeView latest={reading} offline={isOffline && !simulation} loading={buildingHome ? buildingReading === undefined : !shownLatest} onDevice={resident ? undefined : () => go("device")} />}
            {view === "today" && <TodayView latest={shownLatest} capacity={active?.capacity} />}
            {view === "weather" && <WeatherView weather={weather} capacity={active?.capacity} isPrimary={isPrimaryStation} />}
            {view === "device" && <DeviceView latest={shownLatest} active={true} stationId={stations.length > 1 ? selectedId : undefined} isPrimary={isPrimaryStation} onBack={() => go("home")} />}
          </div>
          <div className={view === "history" ? "view-anim" : "hidden"}>
            <HistoryView key={resident ? "public" : "operator"} active={view === "history"} resident={resident} stationId={stations.length > 1 ? selectedId : undefined} isPrimary={isPrimaryStation} capacity={active?.capacity} />
          </div>

          {/* Keep the open-source attribution. */}
          <footer className="mt-9 mb-1 text-center">
            {building && (
              <div className="mb-2">
                {resident
                  ? <button type="button" className="min-h-11 px-4 font-semibold text-use" onClick={() => setOperatorLogin(true)}>{copy.auth.operatorSignIn}</button>
                  : <button type="button" className="min-h-11 px-4 font-semibold text-use" onClick={() => { setLogoutFailed(false); postLogout().catch(() => setLogoutFailed(true)); }}>{copy.auth.signOut}</button>}
                {logoutFailed && <p role="alert" className="text-body">{copy.auth.signOutError}</p>}
              </div>
            )}
            <a
              href={REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-[11px] text-muted/70 hover:text-muted active:opacity-70 transition-colors"
            >
              <svg viewBox="0 0 24 24" className="w-3.5 h-3.5" fill="currentColor" aria-hidden="true">
                <path d="M12 .5C5.7.5.5 5.7.5 12c0 5.1 3.3 9.4 7.9 10.9.6.1.8-.3.8-.6 0-.3 0-1.1 0-2-3.2.7-3.9-1.5-3.9-1.5-.5-1.3-1.3-1.7-1.3-1.7-1.1-.7.1-.7.1-.7 1.2.1 1.8 1.2 1.8 1.2 1 1.8 2.7 1.3 3.4 1 .1-.8.4-1.3.7-1.6-2.6-.3-5.3-1.3-5.3-5.8 0-1.3.5-2.3 1.2-3.1-.1-.3-.5-1.6.1-3.2 0 0 1-.3 3.3 1.2a11.4 11.4 0 0 1 6 0c2.3-1.5 3.3-1.2 3.3-1.2.6 1.6.2 2.9.1 3.2.8.8 1.2 1.8 1.2 3.1 0 4.5-2.7 5.5-5.3 5.8.4.4.8 1.1.8 2.2 0 1.6 0 2.9 0 3.3 0 .3.2.7.8.6 4.6-1.5 7.9-5.8 7.9-10.9C23.5 5.7 18.3.5 12 .5z" />
              </svg>
              <span>{APP_NAME} · {copy.app.credit}</span>
            </a>
          </footer>
        </div>
      </div>
      </PullToRefresh>
      <BottomNav view={view === "device" ? "home" : view} resident={resident} onGo={go} />
      {(!devMode || installPreviewTick > 0) && <InstallPrompt key={installPreviewTick} forceShow={installPreviewTick > 0} />}
      {devMode && !building && <DevPanel current={simulation} onPick={setSim} onPreviewInstall={() => setInstallPreviewTick((t) => t + 1)} />}
    </>
  );
}
