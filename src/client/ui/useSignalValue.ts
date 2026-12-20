/* Reads a signal in a React component and re-renders when it changes. */
import type { ReadonlySignal } from "@preact/signals-core";
import { useSyncExternalStore } from "react";

export function useSignalValue<T>(s: ReadonlySignal<T>): T {
  return useSyncExternalStore((changed) => s.subscribe(() => changed()), () => s.peek());
}
