/* The last station data this device received, kept between launches so the first paint
   never waits on the network. The day is kept only while it is still today, and it is
   stored as columns, like on the wire. Anything that does not validate is dropped. */
import * as v from "valibot";
import { applyPatch, dayPatch, DayPatch, Status } from "../../shared/contract";
import type { Saved } from "./link";

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const KEY = "deye:station";
const Stored = v.object({ v: v.literal(2), status: Status, day: v.nullable(DayPatch) });

export function loadSaved(storage: StorageLike | null, today: string): Saved | null {
  try {
    const raw = storage?.getItem(KEY);
    if (!raw) return null;
    const parsed = v.safeParse(Stored, JSON.parse(raw));
    if (!parsed.success) {
      storage?.removeItem(KEY);
      return null;
    }
    const { status, day } = parsed.output;
    const kept = day && day.date === today ? applyPatch(null, day) : null;
    return { status, day: kept === "resync" ? null : kept };
  } catch {
    return null;
  }
}

export function save(storage: StorageLike | null, { status, day }: Saved): void {
  try {
    storage?.setItem(KEY, JSON.stringify({ v: 2, status, day: day && dayPatch(day, null) }));
  } catch { /* full or disabled storage: the next launch simply starts empty */ }
}
