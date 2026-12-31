/* When the page is hidden, shown again, focused, or loses and regains the network. */

type PageEvent = "visibilitychange" | "pageshow" | "focus" | "online" | "offline" | "pagehide";

/** Everything after which an open page may show old data. */
const RESUME_EVENTS: readonly PageEvent[] = ["visibilitychange", "pageshow", "focus", "online"];

/** Calls `handler` at each of the events; returns how to stop. */
export function onPage(events: readonly PageEvent[], handler: () => void): () => void {
  const target = (event: PageEvent) => (event === "visibilitychange" ? document : window);
  for (const event of events) target(event).addEventListener(event, handler);
  return () => {
    for (const event of events) target(event).removeEventListener(event, handler);
  };
}

/** One resume is often reported by several events. */
const SAME_RESUME_MS = 500;

/** Calls `refresh` every so often while the page is shown, and as soon as it is shown again. */
export function repeatWhileShown(everyMs: number, refresh: () => void): () => void {
  let last = Date.now();
  let timer: ReturnType<typeof setInterval> | undefined;
  const run = () => {
    last = Date.now();
    refresh();
  };
  const resume = () => {
    clearInterval(timer);
    if (document.hidden) return;
    if (Date.now() - last > SAME_RESUME_MS) run();
    timer = setInterval(run, everyMs);
  };
  resume();
  const stop = onPage(RESUME_EVENTS, resume);
  return () => {
    clearInterval(timer);
    stop();
  };
}
