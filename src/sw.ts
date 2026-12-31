/* The service worker. Build files are precached for offline use. Pages come from the
   network, so an online launch always gets the current shell and never an older one whose
   API is gone; the precached shell, which matches the precached files, answers only when
   the network fails, errs or takes over 3 s (a weak signal during an outage). */
import { clientsClaim } from "workbox-core";
import {
  cleanupOutdatedCaches,
  precacheAndRoute,
  PrecacheFallbackPlugin,
  type PrecacheEntry,
} from "workbox-precaching";
import { NavigationRoute, registerRoute } from "workbox-routing";
import { NetworkOnly } from "workbox-strategies";

declare const self: { __WB_MANIFEST: (string | PrecacheEntry)[]; skipWaiting(): Promise<void> };

const refuseServerErrors = {
  fetchDidSucceed: async ({ response }: { response: Response }) => {
    if (response.status >= 500) throw new Error(`HTTP ${response.status}`);
    return response;
  },
};

registerRoute(
  new NavigationRoute(
    new NetworkOnly({
      networkTimeoutSeconds: 3,
      plugins: [refuseServerErrors, new PrecacheFallbackPlugin({ fallbackURL: "index.html" })],
    }),
    { denylist: [/^\/api\//] },
  ),
);

// After the page route: the first match answers, and the precache would answer "/" with its own index.html.
precacheAndRoute(self.__WB_MANIFEST);
cleanupOutdatedCaches();
void self.skipWaiting();
clientsClaim();
