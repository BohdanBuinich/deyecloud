import { signal } from "@preact/signals";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { installSplash, SPLASH_MAX_MS, SPLASH_MIN_MS } from "./splash";

const state = () => {
  const s = document.getElementById("splash");
  return !s ? "gone" : "leaving" in s.dataset ? "leaving" : "shown";
};
let faded: () => void;

beforeEach(() => {
  vi.useFakeTimers();
  document.body.innerHTML = '<div id="splash"></div>';
  const finished = new Promise<void>((resolve) => {
    faded = resolve;
  });
  // happy-dom has no animations.
  document.getElementById("splash")!.getAnimations = () => [{ finished } as unknown as Animation];
});
afterEach(() => {
  vi.useRealTimers();
});

it("stays its shortest time even when the page is ready at once, and goes after its fade", async () => {
  const gone = installSplash(() => true);
  await vi.advanceTimersByTimeAsync(SPLASH_MIN_MS - 1);
  expect(state()).toBe("shown");
  await vi.advanceTimersByTimeAsync(1);
  expect(state()).toBe("leaving");
  faded();
  await gone;
  expect(state()).toBe("gone");
});

it("leaves as soon as a later answer makes the page ready", async () => {
  const ready = signal(false);
  void installSplash(() => ready.value);
  await vi.advanceTimersByTimeAsync(SPLASH_MIN_MS + 300);
  expect(state()).toBe("shown");
  ready.value = true;
  await vi.advanceTimersByTimeAsync(0);
  expect(state()).toBe("leaving");
});

it("does not keep anyone waiting for an answer that does not come", async () => {
  void installSplash(() => false);
  await vi.advanceTimersByTimeAsync(SPLASH_MAX_MS);
  expect(state()).toBe("leaving");
});
