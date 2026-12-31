/* The one station link of this page, started at once (it needs no session), told when
   the page hides, shows, goes offline or comes back online. */
import { API } from "../../shared/api";
import { holdingQuery } from "../../shared/contract";
import { get } from "../api/http";
import { onPage } from "../app/pageEvents";
import { report } from "../app/report";
import { device } from "../app/storage";
import { seenBuild } from "../app/version";
import { loadSaved, save } from "./cache";
import { serverClock } from "./clock";
import { StationLink } from "./link";

export const station = new StationLink({
  openSocket: (holding, on) => {
    const ws = new WebSocket(
      `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}${API.live}${holdingQuery(holding)}`,
    );
    ws.onmessage = (event) => on.message(event.data);
    ws.onclose = (event) => on.close(event.code);
    return ws;
  },
  fetchSync: (holding) => get<unknown>(`${API.status}${holdingQuery(holding)}`),
  load: () => loadSaved(device, serverClock),
  save: (saved) => save(device, serverClock, saved),
  onBuild: seenBuild,
  report,
  clock: serverClock,
  elapsedNow: () => performance.now(),
});

/** Starts the link and follows the page's visibility and network; returns how to stop. */
export function startStation(): () => void {
  station.start();
  const stops = [
    onPage(["visibilitychange", "pageshow"], () => {
      if (document.hidden) station.hide();
      else station.show();
    }),
    onPage(["online"], () => void station.retryNow()),
    onPage(["offline"], () => station.check()),
  ];
  return () => {
    for (const stop of stops) stop();
    station.stop();
  };
}
