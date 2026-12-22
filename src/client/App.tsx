/* The app: the bar, and one of three screens; or only the update screen when this page is
   outdated. Building data never waits for a session; only the Inverter screen asks for one. */
import { useEffect } from "preact/hooks";
import { postLogout } from "./api/endpoints";
import { TABS, useRoute } from "./app/router";
import { outdated } from "./app/version";
import { nowState } from "./domain/now";
import { HistoryScreen } from "./features/history/HistoryScreen";
import { NowScreen } from "./features/now/NowScreen";
import { PinScreen } from "./features/pin/PinScreen";
import { AppBar, useBuildingName } from "./features/shell/AppBar";
import { UpdateScreen } from "./features/shell/UpdateScreen";
import { useNow } from "./hooks/useNow";
import { useI18n } from "./i18n/useI18n";
import { role, setRole } from "./state/session";
import { startStation, station } from "./state/station";
import { lazy } from "./ui/lazy";
import { Notice } from "./ui/States";
import { toast, ToastRegion } from "./ui/Toast";

const InverterScreen = lazy(() => import("./features/inverter/InverterScreen").then((m) => m.InverterScreen));

function Dashboard() {
  const { t: msg } = useI18n();
  const now = useNow();
  const [tab, go] = useRoute();
  useEffect(startStation, []);
  // An operator is likely to open their screen: have it ready.
  useEffect(() => { if (role.value === "operator") InverterScreen.preload(); }, []);

  const status = station.status.value, day = station.day.value, contact = station.contact.value;
  const state = nowState(status, now);
  const offline = contact === "lost";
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
      case "now": return <NowScreen s={state} now={now} day={day} contact={contact} onRetry={() => station.retryNow()} />;
      case "history": return <HistoryScreen now={now} today={day} />;
      case "inverter": return role.value === "operator" ? <InverterScreen now={now} onLogout={() => void signOut()} /> : <PinScreen onTry={InverterScreen.preload} onDone={signedIn} />;
    }
  }

  return (
    <div className="app">
      <AppBar tab={tab} go={go} status={status} state={state} now={now} offline={offline} />
      <main className="screen" key={tab}>
        {offline && status && tab !== "inverter" && (
          <Notice tone="stale" icon="offline" role="status"><b>{msg("app.offline")}</b>{msg("app.offlineCached")}</Notice>
        )}
        {screen()}
      </main>
      <ToastRegion />
    </div>
  );
}

/** Leaving the dashboard also closes its live link. */
export default function App() {
  return outdated.value ? <UpdateScreen /> : <Dashboard />;
}
