import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";

/** Seconds since epoch, re-read every `everyMs`. */
export function useNow(everyMs = 30_000): number {
  const [now, setNow] = useState(() => Date.now() / 1000);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now() / 1000), everyMs);
    return () => clearInterval(id);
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

/** Load data for `key`; reload every `everyMs` while the page is visible and at once
 *  when it comes back. A new key starts empty; a failed reload keeps the last good
 *  data (with `error` set). `load = null` loads nothing. */
export function useLoad<T>(load: (() => Promise<T>) | null, key: string, everyMs = 0): Loaded<T> {
  const [state, setState] = useState<{ key: string; data: T | null; error: boolean; loading: boolean }>({ key, data: null, error: false, loading: !!load });
  const loadRef = useRef(load);
  useLayoutEffect(() => { loadRef.current = load; });
  const gen = useRef(0);
  const enabled = !!load;

  const run = useCallback(async (): Promise<T | null> => {
    const fn = loadRef.current;
    if (!fn) return null;
    const me = ++gen.current;
    setState((s) => ({ ...s, loading: true }));
    try {
      const data = await fn();
      if (me === gen.current) setState({ key, data, error: false, loading: false });
      return data;
    } catch {
      if (me === gen.current) setState((s) => ({ ...s, key, error: true, loading: false }));
      return null;
    }
  }, [key]);

  useEffect(() => {
    if (!enabled) return;
    setState((s) => (s.key === key ? s : { key, data: null, error: false, loading: true }));
    void run();
    if (!everyMs) return;
    let id = setInterval(run, everyMs);
    const onVisible = () => {
      clearInterval(id);
      if (document.visibilityState === "visible") { void run(); id = setInterval(run, everyMs); }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => { clearInterval(id); document.removeEventListener("visibilitychange", onVisible); };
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
