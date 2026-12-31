/* The last station data this device received, kept between launches so the first paint
   never waits on the network, with the server's clock it was judged by. The day is kept
   only while it is still today, and it is stored as columns, like on the wire. Anything
   that does not validate is dropped. */
import * as v from "valibot";
import { applyPatch, dayPatch, DayPatch, Status } from "../../shared/contract";
import { STORAGE_KEYS } from "../../shared/page";
import type { Store } from "../app/storage";
import { dayOf } from "../domain/format";
import type { ServerClock } from "./clock";
import type { Saved } from "./link";

const KEY = STORAGE_KEYS.station;
/** Raised when the stored shape changes: data of another version is dropped. */
const VERSION = 4;
const Stored = v.object({
  v: v.literal(VERSION),
  clockOffset: v.pipe(v.number(), v.finite()),
  status: Status,
  day: v.nullable(DayPatch),
});

function parse(json: string): v.InferOutput<typeof Stored> | null {
  try {
    const parsed = v.safeParse(Stored, JSON.parse(json));
    return parsed.success ? parsed.output : null;
  } catch {
    return null;
  }
}

/** The saved data; `clock` is set to the server's time as it was last known. */
export function loadSaved(store: Store, clock: ServerClock): Saved | null {
  const json = store.get(KEY);
  const stored = json && parse(json);
  if (!stored) {
    if (json) store.set(KEY, null);
    return null;
  }
  clock.offset.value = stored.clockOffset;
  const day = stored.day?.date === dayOf(clock.now()) ? applyPatch(null, stored.day) : null;
  return { status: stored.status, day: day === "resync" ? null : day };
}

export const save = (store: Store, clock: ServerClock, { status, day }: Saved): void => {
  store.set(
    KEY,
    JSON.stringify({
      v: VERSION,
      clockOffset: clock.offset.peek(),
      status,
      day: day && dayPatch(day, null),
    } satisfies v.InferInput<typeof Stored>),
  );
};
