/* The one station link of this page, started at once (it needs no session), told when
   the page hides, shows, goes offline or comes back online. */
import { holdingQuery, LIVE_PATH, STATUS_PATH } from "../../shared/contract";
import { BUILD } from "../../shared/build";
import { get } from "../api/http";
import { onPage } from "../app/pageEvents";
import { report } from "../app/report";
import { device } from "../app/storage";
import { checkBuild } from "../app/update";
import { today } from "../domain/format";
import { loadSaved, save } from "./cache";
import { serverClock } from "./clock";
import { StationLink } from "./link";

export const station = new StationLink({
  openSocket: (holding, on) => {
    const ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}${LIVE_PATH}${holdingQuery(holding)}`);
    ws.onmessage = (event) => on.message(event.data);
    ws.onclose = (event) => on.close(event.code);
    return ws;
  },
  fetchSync: (holding) => get<unknown>(`${STATUS_PATH}${holdingQuery(holding)}`),
  load: () => loadSaved(device, today()),
  save: (saved) => save(device, saved),
  build: BUILD,
  onSkew: checkBuild,
  report,
  clock: serverClock,
  elapsedNow: () => performance.now(),
});

/** Starts the link and follows the page's visibility and network; returns how to stop. */
export function startStation(): () => void {
  station.start();
  const stops = [
    onPage(["visibilitychange", "pageshow"], () => { if (document.hidden) station.hide(); else station.show(); }),
    onPage(["online"], () => station.retryNow()),
    onPage(["offline"], () => station.check()),
  ];
  return () => { for (const stop of stops) stop(); station.stop(); };
}
