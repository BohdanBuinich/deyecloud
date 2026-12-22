/* The app: the bar, and one of three screens. Building data never waits for a session;
   only the Inverter screen asks for one. */
import { useEffect } from "preact/hooks";
import { postLogout } from "./api/endpoints";
import { TABS, useRoute } from "./app/router";
import { loadCurrent } from "./app/update";
import { nowState } from "./domain/now";
import { HistoryScreen } from "./features/history/HistoryScreen";
import { NowScreen } from "./features/now/NowScreen";
import { PinScreen } from "./features/pin/PinScreen";
import { AppBar, useBuildingName } from "./features/shell/AppBar";
import { useNow } from "./hooks/useNow";
import { useI18n } from "./i18n/useI18n";
import { role, setRole } from "./state/session";
import { startStation, station } from "./state/station";
import { lazy } from "./ui/lazy";
import { Notice } from "./ui/States";
import { toast, ToastRegion } from "./ui/Toast";

const InverterScreen = lazy(() => import("./features/inverter/InverterScreen").then((m) => m.InverterScreen));

export default function App() {
  const { t: msg } = useI18n();
  const now = useNow();
  const [tab, go] = useRoute();
  useEffect(startStation, []);

  const status = station.status.value, day = station.day.value, conn = station.conn.value;
  const state = nowState(status, now);
  const offline = conn === "offline";
  const name = useBuildingName(status);
  const label = msg(TABS.find(({ id }) => id === tab)!.label);
  useEffect(() => { document.title = `${label} · ${name}`; }, [label, name]);

  function signedIn() {
    setRole("operator");
    toast("auth.signedIn");
  }

  async function signOut() {
    try {
      await postLogout();
      toast("auth.signedOut");
      go("now");
    } catch { toast("auth.signOutFailed", { tone: "low" }); }
  }

  function screen() {
    switch (tab) {
      case "now": return <NowScreen s={state} now={now} day={day} onRetry={() => station.retryNow()}
        pending={status ? null : conn === "offline" ? conn : conn === "connecting" || conn === "outdated" ? "connecting" : null} />;
      case "history": return <HistoryScreen now={now} today={day} />;
      case "inverter": return role.value === "operator" ? <InverterScreen now={now} onLogout={() => void signOut()} /> : <PinScreen onDone={signedIn} />;
    }
  }

  return (
    <div className="app">
      <AppBar tab={tab} go={go} status={status} state={state} now={now} offline={offline} />
      <main className="screen" key={tab}>
        {conn === "outdated" && (
          <Notice icon="refresh" role="status"><b>{msg("app.outdated")}</b> <button type="button" className="btn-link" onClick={() => void loadCurrent()}>{msg("app.update")}</button></Notice>
        )}
        {offline && status && tab !== "inverter" && (
          <Notice tone="stale" icon="offline" role="status"><b>{msg("app.offline")}</b>{msg("app.offlineCached")}</Notice>
        )}
        {screen()}
      </main>
      <ToastRegion />
    </div>
  );
}
