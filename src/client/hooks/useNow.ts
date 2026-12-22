import { useEffect, useState } from "preact/hooks";
import { onPage } from "../app/pageEvents";
import { serverClock } from "../state/clock";

/** Server time in unix seconds, re-read every `everyMs` and when the page is shown again. */
export function useNow(everyMs = 30_000): number {
  const [now, setNow] = useState(() => serverClock.now());
  useEffect(() => {
    const read = () => { if (!document.hidden) setNow(serverClock.now()); };
    const timer = setInterval(read, everyMs);
    const stop = onPage(["visibilitychange", "pageshow"], read);
    return () => { clearInterval(timer); stop(); };
  }, [everyMs]);
  return now;
}
