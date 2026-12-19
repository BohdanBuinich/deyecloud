/* The building's live data, pushed by the station over one WebSocket: a snapshot on
   connect, a tick after every collection, a whole day after an import. The socket
   reconnects with backoff (1 s doubling to 30 s), closes after a minute in the
   background and asks for a fresh snapshot when the page comes back. */
import { useCallback, useEffect, useRef, useState } from "react";
import { liveUrl, type Day, type LiveMessage, type Status } from "../api/endpoints";
import { reduceLive, type LiveState } from "../domain/liveState";
import { nowState, type NowState } from "../domain/now";

const FIRST_RETRY_MS = 1000, MAX_RETRY_MS = 30_000, HIDDEN_CLOSE_MS = 60_000, REFRESH_TIMEOUT_MS = 8000;

export interface LiveData {
  status: Status | null;
  state: NowState;
  day: Day | null;
  offline: boolean;            // the socket is down and reconnecting
  refreshing: boolean;
  refresh: () => Promise<"new" | "same" | "failed">;
}

export function useLive(enabled: boolean, now: number): LiveData {
  const [live, setLive] = useState<LiveState>({ status: null, day: null });
  const [offline, setOffline] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const held = useRef(live);
  const socket = useRef<WebSocket | null>(null);
  const waiters = useRef<((ok: boolean) => void)[]>([]);

  useEffect(() => {
    if (!enabled) return;
    let stopped = false, paused = false, delay = FIRST_RETRY_MS;
    let retry: ReturnType<typeof setTimeout> | undefined, hiddenTimer: ReturnType<typeof setTimeout> | undefined;
    const settle = (ok: boolean) => { for (const w of waiters.current.splice(0)) w(ok); };

    const connect = () => {
      clearTimeout(retry);
      if (stopped || paused || socket.current) return;
      const ws = new WebSocket(liveUrl());
      socket.current = ws;
      ws.onopen = () => { delay = FIRST_RETRY_MS; setOffline(false); };
      ws.onmessage = (event) => {
        let msg: LiveMessage;
        try { msg = JSON.parse(String(event.data)) as LiveMessage; } catch { return; }
        const out = reduceLive(held.current, msg);
        held.current = out.state;
        setLive(out.state);
        if (out.resync) ws.send("resync");
        if (msg.type !== "tick") settle(true);
      };
      ws.onclose = () => {
        if (socket.current === ws) socket.current = null;
        settle(false);
        if (stopped || paused) return;
        setOffline(true);
        retry = setTimeout(connect, delay);
        delay = Math.min(delay * 2, MAX_RETRY_MS);
      };
    };

    const resume = () => {
      clearTimeout(hiddenTimer);
      if (document.hidden) {
        hiddenTimer = setTimeout(() => { paused = true; socket.current?.close(1000); }, HIDDEN_CLOSE_MS);
        return;
      }
      paused = false;
      const ws = socket.current;
      if (ws?.readyState === WebSocket.OPEN) ws.send("resync");
      else if (!ws) { delay = FIRST_RETRY_MS; connect(); }
    };
    const online = () => { delay = FIRST_RETRY_MS; connect(); };

    connect();
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("pageshow", resume);
    window.addEventListener("online", online);
    return () => {
      stopped = true;
      clearTimeout(retry);
      clearTimeout(hiddenTimer);
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("pageshow", resume);
      window.removeEventListener("online", online);
      socket.current?.close(1000);
      socket.current = null;
    };
  }, [enabled]);

  const refresh = useCallback(() => new Promise<"new" | "same" | "failed">((resolve) => {
    const ws = socket.current;
    if (ws?.readyState !== WebSocket.OPEN) { resolve("failed"); return; }
    const before = held.current.status?.reading?.observedAt;
    setRefreshing(true);
    let done = false;
    const finish = (ok: boolean) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      setRefreshing(false);
      resolve(!ok ? "failed" : held.current.status?.reading?.observedAt !== before ? "new" : "same");
    };
    const timer = setTimeout(() => finish(false), REFRESH_TIMEOUT_MS);
    waiters.current.push(finish);
    ws.send("resync");
  }), []);

  return { status: live.status, state: nowState(live.status, now), day: live.day, offline, refreshing, refresh };
}
