/* The building's data for the whole app: one station link per page, started at once (it
   needs no session), told when the page hides, shows or comes back online. */
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { getStatus, liveUrl, type Day, type Status } from "../api/endpoints";
import { report } from "../app/report";
import { checkBuild } from "../app/update";
import { today } from "../domain/format";
import { nowState, type NowState } from "../domain/now";
import { BUILD } from "../../shared/build";
import { loadSnapshot, saveSnapshot } from "./cache";
import { StationLink, type Conn, type RefreshResult } from "./link";

const storage = () => { try { return window.localStorage; } catch { return null; } };

let shared: StationLink | null = null;
function link(): StationLink {
  shared ??= new StationLink({
    openSocket: (on) => {
      const ws = new WebSocket(liveUrl());
      ws.onmessage = (event) => on.message(event.data);
      ws.onclose = (event) => on.close(event.code);
      return ws;
    },
    fetchStatus: getStatus,
    load: () => loadSnapshot(storage(), today()),
    save: (snapshot) => saveSnapshot(storage(), snapshot),
    build: BUILD,
    onSkew: checkBuild,
    report,
    now: () => performance.now(),
  });
  return shared;
}

export interface StationData {
  status: Status | null;
  day: Day | null;
  state: NowState;
  conn: Conn;
  refreshing: boolean;
  refresh: () => Promise<RefreshResult>;
  retryNow: () => void;
}

export function useStation(now: number): StationData {
  const l = link();
  const s = useSyncExternalStore(l.subscribe, l.getState);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    const visibility = () => { if (document.hidden) l.hide(); else l.show(); };
    const online = () => l.retryNow();
    l.start();
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("pageshow", visibility);
    window.addEventListener("online", online);
    return () => {
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("pageshow", visibility);
      window.removeEventListener("online", online);
      l.stop();
    };
  }, [l]);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    try { return await l.refresh(); } finally { setRefreshing(false); }
  }, [l]);

  const retryNow = useCallback(() => l.retryNow(), [l]);

  return { status: s.status, day: s.day, state: nowState(s.status, now), conn: s.conn, refreshing, refresh, retryNow };
}
