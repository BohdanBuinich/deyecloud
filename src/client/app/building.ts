/* The building's live data shared by the shell, "Зараз" and today's history: one
   status request a minute (every 20 s while the server is unreachable) that also
   brings today's new samples. An operator poll refreshes it at once. */
import { useCallback, useEffect, useRef, useState } from "react";
import { getStatus, type BuildingStatus } from "../api/endpoints";
import { today } from "../domain/format";
import { dayRequest, mergeDay, type LiveDay } from "../domain/liveDay";
import { nowState, type NowState } from "../domain/now";
import { useLoad, useWindowEvent } from "../ui/hooks";

/** Dispatched on window after an operator poll brought new data. */
export const POLLED = "deye:polled";

const STATUS_MS = 60_000, RETRY_MS = 20_000;

export interface BuildingData {
  status: BuildingStatus | null;
  state: NowState;
  day: LiveDay | null;
  offline: boolean;            // the last status request failed
  refreshing: boolean;
  refresh: () => Promise<"new" | "same" | "failed">;
}

export function useBuilding(enabled: boolean, now: number): BuildingData {
  const held = useRef<LiveDay | null>(null);
  const load = useCallback(async () => {
    const date = today();
    const status = await getStatus(dayRequest(held.current, date));
    if (status.day) held.current = mergeDay(held.current, status.day);
    return { status, day: held.current?.date === date ? held.current : null };
  }, []);
  const live = useLoad(enabled ? load : null, enabled ? "status" : "off", STATUS_MS);
  const offline = live.error;

  const reload = live.reload;
  useEffect(() => {
    if (!offline) return;
    const id = setInterval(() => { if (!document.hidden) void reload(); }, RETRY_MS);
    return () => clearInterval(id);
  }, [offline, reload]);
  useWindowEvent(POLLED, () => { void reload(); });

  const [refreshing, setRefreshing] = useState(false);
  const seen = live.data?.status.reading?.observedAt;
  const refresh = useCallback(async () => {
    setRefreshing(true);
    const fresh = await reload();
    setRefreshing(false);
    return !fresh ? "failed" : fresh.status.reading?.observedAt !== seen ? "new" : "same";
  }, [reload, seen]);

  const status = live.data?.status ?? null;
  return { status, state: nowState(status, now), day: live.data?.day ?? null, offline, refreshing, refresh };
}
