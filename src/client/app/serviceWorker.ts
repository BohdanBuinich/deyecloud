/* The service worker: the app opens without a network, and an installed app, which can
   resume without a navigation, looks for a new version whenever it returns. */
import { registerSW } from "virtual:pwa-register";
import { onPage, RESUME_EVENTS } from "./pageEvents";

const EVERY_MS = 30 * 60_000, AT_MOST_EVERY_MS = 5000;

export function installServiceWorker(): void {
  registerSW({
    immediate: true,
    onRegisteredSW(_url, registration) {
      if (!registration) return;
      let checkedAt = 0;
      const check = () => {
        if (document.hidden || !navigator.onLine || Date.now() - checkedAt < AT_MOST_EVERY_MS) return;
        checkedAt = Date.now();
        void registration.update().catch(() => {});
      };
      onPage(RESUME_EVENTS, check);
      setInterval(check, EVERY_MS);
    },
  });
}
