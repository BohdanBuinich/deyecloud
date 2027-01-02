/* The app: the bar, and one of three screens; or only the update screen when this page is
   outdated. Building data never waits for a session; only the Inverter screen asks for one. */
import { useEffect } from "preact/hooks";
import { route } from "./app/route";
import { outdated } from "./app/version";
import { nowState } from "./domain/now";
import { HistoryScreen } from "./features/history/HistoryScreen";
import { NowScreen } from "./features/now/NowScreen";
import { PinScreen } from "./features/pin/PinScreen";
import { AppBar, useBuildingName } from "./features/shell/AppBar";
import { TAB_LABELS } from "./features/shell/Navigation";
import { UpdateScreen } from "./features/shell/UpdateScreen";
import { useNow } from "./hooks/useNow";
import { useI18n } from "./i18n/useI18n";
import { startStation, station } from "./live/station";
import { role, setRole } from "./state/session";
import { lazy } from "./ui/lazy";
import { toast, ToastRegion } from "./ui/Toast";

const InverterScreen = lazy(() => import("./features/inverter/InverterScreen").then((m) => m.InverterScreen));

function Dashboard() {
  const { t: msg } = useI18n();
  const now = useNow();
  const place = route.value;
  useEffect(startStation, []);
  // An operator is likely to open their screen: have it ready.
  useEffect(() => {
    if (role.value === "operator") InverterScreen.preload();
  }, []);

  const status = station.status.value,
    day = station.day.value,
    contact = station.contact.value;
  const state = nowState(status, now);
  const offline = contact === "lost";
  const name = useBuildingName(status);
  const label = msg(TAB_LABELS[place.tab]);
  useEffect(() => {
    document.title = `${label} · ${name}`;
  }, [label, name]);

  // Said once, over the page; the freshness chip shows it for as long as it lasts.
  useEffect(() => {
    if (offline) toast("app.offlineToast", { tone: "low" });
  }, [offline]);

  function signedIn() {
    setRole("operator");
    toast("auth.signedIn");
  }

  function screen() {
    switch (place.tab) {
      case "now":
        return <NowScreen s={state} now={now} day={day} contact={contact} onRetry={() => station.retryNow()} />;
      case "history":
        return <HistoryScreen now={now} today={day} period={place.period} selected={place.date} />;
      case "inverter":
        return role.value === "operator" ? (
          <InverterScreen now={now} place={place} />
        ) : (
          <PinScreen onTry={InverterScreen.preload} onDone={signedIn} />
        );
    }
  }

  return (
    <div className="app">
      <AppBar tab={place.tab} status={status} state={state} now={now} offline={offline} />
      <main className="screen" key={place.tab}>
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
