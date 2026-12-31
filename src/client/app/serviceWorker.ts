/* The service worker (src/sw.ts), which lets the app open without a network. */

const STORED_WITHIN_MS = 30_000;

export function installServiceWorker(): void {
  // Private windows and blocked storage refuse it; the app works without.
  if (import.meta.env.PROD) void navigator.serviceWorker?.register("/sw.js").catch(() => {});
}

/** Resolves when a worker has stored its files and taken over. */
function inCharge(worker: ServiceWorker): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("The new version took too long to download")), STORED_WITHIN_MS);
    const check = () => {
      if (worker.state !== "activated" && worker.state !== "redundant") return;
      clearTimeout(timer);
      worker.removeEventListener("statechange", check);
      if (worker.state === "activated") resolve();
      else reject(new Error("The new version could not be stored"));
    };
    worker.addEventListener("statechange", check);
    check();
  });
}

/** Stores the server's version of the app on this device, so that a reload opens it even
 *  over a weak connection. Rejects when it cannot be downloaded. */
export async function storeLatest(): Promise<void> {
  const registration = await navigator.serviceWorker?.getRegistration();
  if (!registration) return;
  await registration.update();
  const worker = registration.installing ?? registration.waiting;
  if (worker) await inCharge(worker);
}
