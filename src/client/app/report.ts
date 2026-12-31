/* Loading reports for the Worker's logs: time to first data, socket failures, polling,
   build mismatches and errors. Queued and sent with sendBeacon when the page hides, ten
   seconds after the first data, and at once for a build mismatch (the page reloads next).
   At most PER_PAGE events a page, REPORT_EVENTS a request. */
import { API } from "../../shared/api";
import { BUILD } from "../../shared/build";
import { REPORT_EVENTS, REPORT_TEXT } from "../../shared/contract";
import { onPage } from "./pageEvents";

export type ReportEvent = { k: string } & Record<string, string | number | boolean>;

const PER_PAGE = 100,
  FIRST_FLUSH_MS = 10_000;

export function makeReporter({ build, send }: { build: string; send: (body: string) => void }) {
  const queue: ReportEvent[] = [];
  let taken = 0;
  const flush = () => {
    if (!queue.length) return;
    send(JSON.stringify({ build, events: queue.splice(0, REPORT_EVENTS) }));
  };
  const add = (event: ReportEvent) => {
    if (taken >= PER_PAGE) return;
    taken++;
    queue.push(event);
    if (event.k === "skew") flush();
  };
  return { add, flush };
}

let reporter: ReturnType<typeof makeReporter> | null = null;

/** Queue an event; dropped until the reporter is installed. */
export const report = (event: ReportEvent): void => {
  reporter?.add(event);
  if (event.k === "first") setTimeout(() => reporter?.flush(), FIRST_FLUSH_MS);
};

export function installReporter(): void {
  const send = (body: string) => {
    const blob = new Blob([body], { type: "application/json" });
    if (!navigator.sendBeacon?.(API.clientReport, blob))
      void fetch(API.clientReport, { method: "POST", body, keepalive: true }).catch(() => {});
  };
  reporter = makeReporter({ build: BUILD, send });
  const standalone =
    window.matchMedia?.("(display-mode: standalone)").matches ||
    (navigator as { standalone?: boolean }).standalone === true;
  reporter.add({
    k: "boot",
    standalone: !!standalone,
    sw: !!navigator.serviceWorker?.controller,
    online: navigator.onLine,
  });
  const text = (v: unknown) => String(v instanceof Error ? `${v.name}: ${v.message}` : v).slice(0, REPORT_TEXT);
  window.addEventListener("error", (e) =>
    reporter?.add({
      k: "error",
      msg: text(e.error ?? e.message),
      at: `${e.filename?.split("/").pop() ?? ""}:${e.lineno ?? 0}`,
    }),
  );
  window.addEventListener("unhandledrejection", (e) =>
    reporter?.add({ k: "error", msg: text(e.reason), at: "promise" }),
  );
  onPage(["visibilitychange"], () => {
    if (document.hidden) reporter?.flush();
  });
  onPage(["pagehide"], () => reporter?.flush());
}
