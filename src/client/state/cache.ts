/* The last station data this device received, kept between launches so the first paint
   never waits on the network. The day is kept only while it is still today, and it is
   stored as columns, like on the wire. Anything that does not validate is dropped. */
import * as v from "valibot";
import { applyPatch, dayPatch, DayPatch, Status } from "../../shared/contract";
import type { Store } from "../app/storage";
import type { Saved } from "./link";

const KEY = "deye:station";
const Stored = v.object({ v: v.literal(3), status: Status, day: v.nullable(DayPatch) });

function parse(json: string): v.InferOutput<typeof Stored> | null {
  try {
    const parsed = v.safeParse(Stored, JSON.parse(json));
    return parsed.success ? parsed.output : null;
  } catch { return null; }
}

export function loadSaved(store: Store, today: string): Saved | null {
  const json = store.get(KEY);
  const stored = json && parse(json);
  if (!stored) {
    if (json) store.set(KEY, null);
    return null;
  }
  const day = stored.day?.date === today ? applyPatch(null, stored.day) : null;
  return { status: stored.status, day: day === "resync" ? null : day };
}

export const save = (store: Store, { status, day }: Saved): void => {
  store.set(KEY, JSON.stringify({ v: 3, status, day: day && dayPatch(day, null) }));
};
