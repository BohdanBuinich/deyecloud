/* The last station data this device received, kept between launches so the first paint
   never waits on the network. Today's samples are kept only while it is still that day. */
import type { Snapshot } from "./link";

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const KEY = "deye:station", VERSION = 1;

export function loadSnapshot(storage: StorageLike | null, today: string): Snapshot | null {
  try {
    const raw = storage?.getItem(KEY);
    if (!raw) return null;
    const saved = JSON.parse(raw) as { v?: unknown; status?: unknown; day?: { date?: unknown } | null };
    if (saved.v !== VERSION || !saved.status || typeof saved.status !== "object") return null;
    const day = saved.day && saved.day.date === today ? saved.day : null;
    return { status: saved.status, day } as Snapshot;
  } catch {
    return null;
  }
}

export function saveSnapshot(storage: StorageLike | null, snapshot: Snapshot): void {
  try {
    storage?.setItem(KEY, JSON.stringify({ v: VERSION, ...snapshot }));
  } catch { /* full or disabled storage: the next launch simply starts empty */ }
}
