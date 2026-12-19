/* The building's live data shared by the shell and the "Зараз" screen: status every
   minute (every 20 s while the server is unreachable) and today's samples every
   5 minutes. An operator poll refreshes both at once. */
import { useCallback, useEffect, useState } from "react";
import { getDay, getStatus, type BuildingStatus, type DayHistory } from "../api/endpoints";
import { today } from "../domain/format";
import { nowState, type NowState } from "../domain/now";
import { useLoad, useWindowEvent } from "../ui/hooks";

/** Dispatched on window after an operator poll brought new data. */
export const POLLED = "deye:polled";

const STATUS_MS = 60_000, RETRY_MS = 20_000, DAY_MS = 5 * 60_000;

export interface BuildingData {
  status: BuildingStatus | null;
  state: NowState;
  day: DayHistory | null;
  offline: boolean;            // the last status request failed
  refreshing: boolean;
  refresh: () => Promise<"new" | "same" | "failed">;
}

export function useBuilding(enabled: boolean, now: number): BuildingData {
  const status = useLoad(enabled ? getStatus : null, enabled ? "status" : "off", STATUS_MS);
  const date = today();
  const day = useLoad(enabled ? () => getDay(date) : null, `day:${date}:${enabled}`, DAY_MS);
  const offline = status.error;

  const reloadStatus = status.reload, reloadDay = day.reload;
  useEffect(() => {
    if (!offline) return;
    const id = setInterval(() => void reloadStatus(), RETRY_MS);
    return () => clearInterval(id);
  }, [offline, reloadStatus]);
  useWindowEvent(POLLED, () => { void reloadStatus(); void reloadDay(); });

  const [refreshing, setRefreshing] = useState(false);
  const seen = status.data?.reading?.observedAt;
  const refresh = useCallback(async () => {
    setRefreshing(true);
    const [fresh] = await Promise.all([reloadStatus(), reloadDay()]);
    setRefreshing(false);
    return !fresh ? "failed" : fresh.reading?.observedAt !== seen ? "new" : "same";
  }, [reloadStatus, reloadDay, seen]);

  return { status: status.data, state: nowState(status.data, now), day: day.data, offline, refreshing, refresh };
}
