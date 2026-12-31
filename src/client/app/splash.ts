/* The splash that covers the main page while it opens. index.html draws it, so it is the
   first thing on screen; it leaves once the page has something current to show. It stays
   long enough to be seen as one, and never keeps anyone waiting for a slow connection. */
import { effect } from "@preact/signals";

export const SPLASH_MIN_MS = 800,
  SPLASH_MAX_MS = 2500;

/** `ready` reads signals: whether the page under the splash is worth showing. Resolves once
 *  the splash is gone. */
export async function installSplash(ready: () => boolean): Promise<void> {
  const splash = document.getElementById("splash");
  if (!splash) return;
  const drawnAt = performance.getEntriesByName("first-contentful-paint")[0]?.startTime ?? performance.now();
  const shownFor = (ms: number) =>
    new Promise<void>((resolve) => {
      setTimeout(resolve, Math.max(0, drawnAt + ms - performance.now()));
    });

  let stop = () => {};
  const answered = new Promise<void>((resolve) => {
    stop = effect(() => {
      if (ready()) resolve();
    });
  });
  await Promise.race([Promise.all([shownFor(SPLASH_MIN_MS), answered]), shownFor(SPLASH_MAX_MS)]);
  stop();

  splash.dataset.leaving = ""; // splash.css fades it out
  await Promise.allSettled(splash.getAnimations().map((fade) => fade.finished));
  splash.remove();
}
