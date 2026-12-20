/* An open page from an older deploy reloads itself into the current one. The server names
   its build on every API answer and snapshot; a different build reloads the page once per
   server build, remembered for this tab, so a cache that keeps serving the old shell can
   never cause a reload loop. Navigations go to the network first, so the reload gets the
   current shell. */
import type { StorageLike } from "../state/cache";

export interface UpdaterDeps {
  own: string;
  storage: StorageLike | null;
  reload: () => void;
  report: (event: { k: string } & Record<string, string | number | boolean>) => void;
}

const KEY = "deye:reloadedFor";

export function makeUpdater({ own, storage, reload, report }: UpdaterDeps) {
  return (server: string | null | undefined): void => {
    if (!server || server === own || server === "dev" || own === "dev") return;
    try {
      if (storage?.getItem(KEY) === server) return;
      storage?.setItem(KEY, server);
    } catch { return; /* without storage a loop could not be ruled out */ }
    report({ k: "skew", own, server });
    reload();
  };
}

let check: (server: string | null | undefined) => void = () => {};

/** Called with the server's build wherever one arrives. A no-op until installed. */
export const checkBuild = (server: string | null | undefined): void => check(server);

export function installUpdater(deps: UpdaterDeps): void {
  check = makeUpdater(deps);
}
