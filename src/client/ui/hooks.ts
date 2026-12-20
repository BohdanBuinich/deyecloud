import { serverClock } from "../state/clock";
import { type RefObject } from "preact";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";

/** Server time in unix seconds, re-read every `everyMs`. */
export function useNow(everyMs = 30_000): number {
  const [now, setNow] = useState(() => serverClock.now());
  useEffect(() => {
    const sync = () => { if (!document.hidden) setNow(serverClock.now()); };
    const id = setInterval(sync, everyMs);
    document.addEventListener("visibilitychange", sync);
    window.addEventListener("pageshow", sync);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", sync);
      window.removeEventListener("pageshow", sync);
    };
  }, [everyMs]);
  return now;
}

/** Whole seconds left until `until` (ms epoch), ticking every second; 0 once passed. */
export function useCountdown(until: number): number {
  const [left, setLeft] = useState(0);
  useEffect(() => {
    const read = () => Math.max(0, Math.ceil((until - Date.now()) / 1000));
    setLeft(read());
    if (until <= Date.now()) return;
    const id = setInterval(() => { const v = read(); setLeft(v); if (!v) clearInterval(id); }, 1000);
    return () => clearInterval(id);
  }, [until]);
  return left;
}

/** `reload` resolves to the fresh data, or null when the request failed. */
export interface Loaded<T> { data: T | null; error: boolean; loading: boolean; reload: () => Promise<T | null> }

/** Load data for `key`. Live views refresh in the foreground and on resume or reconnect.
 *  A new key starts empty. A failed reload keeps the last good data. */
export function useLoad<T>(load: (() => Promise<T>) | null, key: string, everyMs = 0): Loaded<T> {
  const [state, setState] = useState<{ key: string; data: T | null; error: boolean; loading: boolean }>({ key, data: null, error: false, loading: !!load });
  const requestRef = useRef({ load, generation: 0 });
  useLayoutEffect(() => { requestRef.current.load = load; });
  const enabled = !!load;

  const run = useCallback(async (): Promise<T | null> => {
    const active = requestRef.current;
    const fn = active.load;
    if (!fn) return null;
    const me = ++active.generation;
    setState((s) => ({ ...s, loading: true }));
    try {
      const data = await fn();
      if (me === active.generation) setState({ key, data, error: false, loading: false });
      return data;
    } catch {
      if (me === active.generation) setState((s) => ({ ...s, key, error: true, loading: false }));
      return null;
    }
  }, [key]);

  useEffect(() => {
    if (!enabled) return;
    const active = requestRef.current;
    setState((s) => (s.key === key ? s : { key, data: null, error: false, loading: true }));
    let lastRefresh = 0;
    const refresh = () => { lastRefresh = Date.now(); void run(); };
    refresh();
    if (!everyMs) return () => { active.generation++; };

    let id: ReturnType<typeof setInterval> | undefined;
    const resume = () => {
      clearInterval(id);
      if (document.hidden) return;
      // Focus, visibility and page restoration can be reported together.
      if (Date.now() - lastRefresh > 500) refresh();
      id = setInterval(refresh, everyMs);
    };
    resume();
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("focus", resume);
    window.addEventListener("pageshow", resume);
    window.addEventListener("online", resume);
    return () => {
      active.generation++;
      clearInterval(id);
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("focus", resume);
      window.removeEventListener("pageshow", resume);
      window.removeEventListener("online", resume);
    };
  }, [key, everyMs, run, enabled]);

  const current = state.key === key;
  return { data: current ? state.data : null, error: current && state.error, loading: state.loading, reload: run };
}

/** An element's content width in CSS px, kept current. Charts draw in real pixels so
 *  text and marks keep their size on every screen. */
export function useWidth<T extends HTMLElement>(fallback: number): [RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [w, setW] = useState(fallback);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => { const x = Math.round(el.clientWidth); if (x > 0) setW(x); };
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

/** Calls `handler` when `event` fires on window. */
export function useWindowEvent(event: string, handler: () => void) {
  const ref = useRef(handler);
  useLayoutEffect(() => { ref.current = handler; });
  useEffect(() => {
    const on = () => ref.current();
    window.addEventListener(event, on);
    return () => window.removeEventListener(event, on);
  }, [event]);
}
