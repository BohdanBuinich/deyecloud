import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { repeatWhileShown } from "../app/pageEvents";
import { keeper, recall, type Answer } from "../state/loaded";

export interface Loaded<T> {
  /** undefined until there is an answer; an answer may itself be null. */
  data: T | undefined;
  /** Server time of that answer. */
  at: number | undefined;
  /** The last request failed; older data stays. */
  failed: boolean;
  /** A request is on its way. */
  loading: boolean;
  /** Settles once the request is over. */
  reload: () => Promise<void>;
}

interface Options {
  /** Repeat this often while the page is shown; 0 loads once. */
  everyMs?: number;
  /** A new version loads again. */
  version?: number;
}

interface State<T> { key: string; answer: Answer<T> | undefined; failed: boolean; loading: boolean }

/** Data for `key`; a null `load` asks for nothing and has nothing. A key loaded before
 *  starts with what it had, and the last good data stays while it loads again. */
export function useLoad<T>(key: string, load: (() => Promise<T>) | null, { everyMs = 0, version = 0 }: Options = {}): Loaded<T> {
  const enabled = load != null;
  const begin = (): State<T> => ({ key, answer: recall<T>(key), failed: false, loading: true });
  const [state, setState] = useState(begin);
  // The newest request wins: an older answer that arrives late is dropped.
  const requestRef = useRef({ load, newest: 0 });
  useLayoutEffect(() => { requestRef.current.load = load; });

  const reload = useCallback(async (): Promise<void> => {
    const request = requestRef.current;
    if (!request.load) return;
    const mine = ++request.newest, keep = keeper();
    setState((s) => ({ ...s, loading: true }));
    try {
      const data = await request.load();
      if (mine === request.newest) setState({ key, answer: keep(key, data), failed: false, loading: false });
    } catch {
      if (mine === request.newest) setState((s) => ({ ...s, failed: true, loading: false }));
    }
  }, [key]);

  useEffect(() => {
    if (!enabled) return;
    const request = requestRef.current;
    setState((s) => (s.key === key ? s : { key, answer: recall<T>(key), failed: false, loading: true }));
    void reload();
    const stop = everyMs ? repeatWhileShown(everyMs, () => void reload()) : undefined;
    return () => { request.newest++; stop?.(); };
  }, [key, everyMs, reload, enabled, version]);

  if (!enabled) return { data: undefined, at: undefined, failed: false, loading: false, reload };
  // A key chosen in this render has no state of its own yet.
  const { answer, failed, loading } = state.key === key ? state : begin();
  return { data: answer?.data, at: answer?.at, failed, loading, reload };
}
