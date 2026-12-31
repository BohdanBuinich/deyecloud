import { useEffect, useState } from "preact/hooks";
import { onPage } from "../app/pageEvents";
import { serverClock } from "../live/clock";

/** Server time in unix seconds: re-read every `everyMs`, when the page is shown again, and
 *  when the server corrects the clock. */
export function useNow(everyMs = 30_000): number {
  const [local, setLocal] = useState(() => Date.now() / 1000);
  useEffect(() => {
    const read = () => {
      if (!document.hidden) setLocal(Date.now() / 1000);
    };
    const timer = setInterval(read, everyMs);
    const stop = onPage(["visibilitychange", "pageshow"], read);
    return () => {
      clearInterval(timer);
      stop();
    };
  }, [everyMs]);
  return serverClock.now(local);
}
