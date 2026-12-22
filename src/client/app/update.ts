/* An open page from an older deploy reloads itself into the current one. The server names
   its build on every API answer and snapshot; a different build reloads the page once per
   server build, remembered for this tab, so a cache that keeps serving the old shell can
   never cause a reload loop. Navigations go to the network first, so the reload gets the
   current shell. */
import { BUILD } from "../../shared/build";
import { report, type ReportEvent } from "./report";
import { tab, type Store } from "./storage";

export interface UpdaterDeps {
  own: string;
  store: Store;
  reload: () => void;
  report: (event: ReportEvent) => void;
}

const KEY = "deye:reloadedFor";

export function makeUpdater({ own, store, reload, report }: UpdaterDeps) {
  return (server: string | null): void => {
    if (!server || server === own || server === "dev" || own === "dev") return;
    // Where the tab cannot remember, a loop could not be ruled out.
    if (store.get(KEY) === server || !store.set(KEY, server)) return;
    report({ k: "skew", own, server });
    reload();
  };
}

let check: (server: string | null) => void = () => {};
/** Called with the server's build wherever one arrives. A no-op until installed. */
export const checkBuild = (server: string | null): void => check(server);

/** Loads the current app past the service worker, whose saved copy may be the outdated one. */
export async function loadCurrent(): Promise<void> {
  const workers = await navigator.serviceWorker?.getRegistrations().catch(() => []) ?? [];
  await Promise.allSettled(workers.map((worker) => worker.unregister()));
  location.reload();
}

const thisPage: UpdaterDeps = { own: BUILD, store: tab, reload: () => location.reload(), report };

export function installUpdater(deps = thisPage): void {
  check = makeUpdater(deps);
}
