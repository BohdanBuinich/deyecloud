/* Whether this page is of the build the server runs. The server names its build in every
   answer; once it names another, the page is outdated for good and the app gives way to
   the update screen (features/shell/UpdateScreen.tsx). */
import { signal } from "@preact/signals";
import { BUILD } from "../../shared/build";
import { report } from "./report";
import { storeLatest } from "./serviceWorker";

export const outdated = signal(false);

/** Takes note of the build named in an answer. Development builds have no versions. */
export function seenBuild(server: string | null, own = BUILD): void {
  if (outdated.value || !server || server === own || server === "dev" || own === "dev") return;
  outdated.value = true;
  report({ k: "skew", own, server });
}

/** Opens the current version. Rejects when it cannot be downloaded. */
export async function openLatest(): Promise<void> {
  await storeLatest();
  location.reload();
}
