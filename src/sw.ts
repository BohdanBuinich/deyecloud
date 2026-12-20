/* The service worker. Build files are precached for offline use. Pages come from the
   network, so an online launch always gets the current shell and never an older one whose
   API is gone; the precached shell, which matches the precached files, answers only when
   the network fails, errs or takes over 3 s (a weak signal during an outage). */
import { clientsClaim } from "workbox-core";
import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute, type PrecacheEntry } from "workbox-precaching";
import { NavigationRoute, registerRoute } from "workbox-routing";

declare const self: { __WB_MANIFEST: (string | PrecacheEntry)[]; skipWaiting(): Promise<void> };

const PAGE_WITHIN_MS = 3000;

precacheAndRoute(self.__WB_MANIFEST);
cleanupOutdatedCaches();
void self.skipWaiting();
clientsClaim();

const shell = createHandlerBoundToURL("index.html");

function fromNetwork(request: Request): Promise<Response> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("slow")), PAGE_WITHIN_MS);
    fetch(request).then((res) => {
      clearTimeout(timer);
      if (res.status >= 500) reject(new Error(`HTTP ${res.status}`));
      else resolve(res);
    }, (error: unknown) => { clearTimeout(timer); reject(error); });
  });
}

registerRoute(new NavigationRoute(async (options) => {
  try { return await fromNetwork(options.request); } catch { return shell(options); }
}, { denylist: [/^\/api\//] }));
