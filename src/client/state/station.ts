/* The one station link of this page, started at once (it needs no session), told when
   the page hides, shows, goes offline or comes back online. */
import { holdingQuery, LIVE_PATH, STATUS_PATH } from "../../shared/contract";
import { BUILD } from "../../shared/build";
import { get } from "../api/http";
import { report } from "../app/report";
import { checkBuild } from "../app/update";
import { today } from "../domain/format";
import { loadSaved, save } from "./cache";
import { serverClock } from "./clock";
import { StationLink } from "./link";

const storage = () => { try { return window.localStorage; } catch { return null; } };

export const station = new StationLink({
  openSocket: (holding, on) => {
    const ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}${LIVE_PATH}${holdingQuery(holding)}`);
    ws.onmessage = (event) => on.message(event.data);
    ws.onclose = (event) => on.close(event.code);
    return ws;
  },
  fetchSync: (holding) => get<unknown>(`${STATUS_PATH}${holdingQuery(holding)}`),
  load: () => loadSaved(storage(), today()),
  save: (saved) => save(storage(), saved),
  build: BUILD,
  onSkew: checkBuild,
  report,
  clock: serverClock,
  elapsedNow: () => performance.now(),
});

/** Starts the link and follows the page's visibility and network. */
export function startStation(): () => void {
  const visibility = () => { if (document.hidden) station.hide(); else station.show(); };
  const online = () => station.retryNow();
  const offline = () => station.check();
  station.start();
  document.addEventListener("visibilitychange", visibility);
  window.addEventListener("pageshow", visibility);
  window.addEventListener("online", online);
  window.addEventListener("offline", offline);
  return () => {
    document.removeEventListener("visibilitychange", visibility);
    window.removeEventListener("pageshow", visibility);
    window.removeEventListener("online", online);
    window.removeEventListener("offline", offline);
    station.stop();
  };
}

