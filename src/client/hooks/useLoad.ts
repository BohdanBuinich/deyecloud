import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { repeatWhileShown } from "../app/pageEvents";

/** `reload` resolves to the fresh data, or null when the request failed. */
export interface Loaded<T> { data: T | null; error: boolean; loading: boolean; reload: () => Promise<T | null> }

interface Options {
  /** Repeat this often while the page is shown; 0 loads once. */
  everyMs?: number;
  /** A new version loads again. */
  version?: number;
}

interface State<T> { key: string; data: T | null; error: boolean; loading: boolean }

/** Data for `key`; a null `load` asks for nothing. A new key starts empty; loading the
 *  same key again keeps the last good data meanwhile. */
export function useLoad<T>(key: string, load: (() => Promise<T>) | null, { everyMs = 0, version = 0 }: Options = {}): Loaded<T> {
  const enabled = load != null;
  const [state, setState] = useState<State<T>>({ key, data: null, error: false, loading: enabled });
  // The newest request wins: an older answer that arrives late is dropped.
  const requestRef = useRef({ load, newest: 0 });
  useLayoutEffect(() => { requestRef.current.load = load; });

  const reload = useCallback(async (): Promise<T | null> => {
    const request = requestRef.current;
    if (!request.load) return null;
    const mine = ++request.newest;
    setState((s) => ({ ...s, loading: true }));
    try {
      const data = await request.load();
      if (mine === request.newest) setState({ key, data, error: false, loading: false });
      return data;
    } catch {
      if (mine === request.newest) setState((s) => ({ ...s, key, error: true, loading: false }));
      return null;
    }
  }, [key]);

  useEffect(() => {
    if (!enabled) return;
    const request = requestRef.current;
    setState((s) => (s.key === key ? s : { key, data: null, error: false, loading: true }));
    void reload();
    const stop = everyMs ? repeatWhileShown(everyMs, () => void reload()) : undefined;
    return () => { request.newest++; stop?.(); };
  }, [key, everyMs, reload, enabled, version]);

  const isCurrent = state.key === key;
  return { data: isCurrent ? state.data : null, error: isCurrent && state.error, loading: state.loading, reload };
}
