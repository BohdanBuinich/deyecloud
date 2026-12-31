import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { repeatWhileShown } from "../app/pageEvents";
import { screenCache, type Answer } from "../state/loaded";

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
}

interface State<T> {
  key: string;
  cache: ReturnType<typeof screenCache>;
  answer: Answer<T> | undefined;
  failed: boolean;
  loading: boolean;
}

/** Data for `key`; a null `load` asks for nothing and has nothing. A key loaded before
 *  starts with what it had, and the last good data stays while it loads again. */
export function useLoad<T>(key: string, load: (() => Promise<T>) | null, { everyMs = 0 }: Options = {}): Loaded<T> {
  const enabled = load != null;
  const cache = screenCache();
  const begin = useCallback(
    (): State<T> => ({
      key,
      cache,
      answer: cache.recall<T>(key),
      failed: false,
      loading: true,
    }),
    [key, cache],
  );
  const [state, setState] = useState(begin);
  const requestRef = useRef({ key, load, newest: 0 });
  useLayoutEffect(() => {
    const request = requestRef.current;
    request.key = key;
    request.load = load;
    return () => {
      request.load = null;
    };
  });

  const reload = useCallback(async (): Promise<void> => {
    const request = requestRef.current;
    if (!request.load || request.key !== key || cache !== screenCache()) return;
    const mine = ++request.newest;
    const current = () => mine === request.newest && request.key === key && cache === screenCache();
    setState((s) => (s.key === key && s.cache === cache ? { ...s, loading: true } : begin()));
    try {
      const data = await request.load();
      if (current()) setState({ key, cache, answer: cache.keep(key, data), failed: false, loading: false });
    } catch {
      if (current()) setState((s) => ({ ...s, failed: true, loading: false }));
    }
  }, [key, cache, begin]);

  useEffect(() => {
    if (!enabled) return;
    const request = requestRef.current;
    void reload();
    const stop = everyMs ? repeatWhileShown(everyMs, () => void reload()) : undefined;
    return () => {
      request.newest++;
      stop?.();
    };
  }, [everyMs, reload, enabled]);

  if (!enabled) return { data: undefined, at: undefined, failed: false, loading: false, reload };
  // A key or session chosen in this render has no state of its own yet.
  const { answer, failed, loading } = state.key === key && state.cache === cache ? state : begin();
  return { data: answer?.data, at: answer?.at, failed, loading, reload };
}
