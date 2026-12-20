/* The live link between a page and the station, over the socket or plain HTTP.

   The page names the day it holds and its newest sample; the station answers with a
   `sync`: its build, its clock, the status and the part of the day the page lacks.
   After every collection each socket gets a `sync` with the new samples. The socket
   heartbeat (ping → pong) is answered by the runtime without waking the station. */
import * as v from "valibot";
import { DayDate, DayPatch } from "./day";
import { Status } from "./status";

export const LIVE_PATH = "/api/live";
export const STATUS_PATH = "/api/status";
export const PROTOCOL = 2;
export const PING = "ping";
export const PONG = "pong";

export const Sync = v.object({
  t: v.literal("sync"),
  build: v.string(),
  serverTime: v.number(),
  status: Status,
  day: v.optional(DayPatch),
});
export type Sync = v.InferOutput<typeof Sync>;

/** Asks for what the page lacks: the samples of `date` from `after` on, or all of today. */
export const Resync = v.object({ t: v.literal("resync"), date: v.nullable(DayDate), after: v.nullable(v.number()) });
export type Resync = v.InferOutput<typeof Resync>;

export interface Holding { date: string | null; after: number | null }

/** Query string for the socket and the HTTP fallback. */
export function holdingQuery({ date, after }: Holding): string {
  const q = new URLSearchParams({ v: String(PROTOCOL) });
  if (date) q.set("date", date);
  if (date && after != null) q.set("after", String(after));
  return `?${q}`;
}

/** What the page holds, from its query; null for a page of an older protocol. */
export function parseHolding(url: URL): Holding | null {
  if (url.searchParams.get("v") !== String(PROTOCOL)) return null;
  const date = url.searchParams.get("date");
  const after = Number(url.searchParams.get("after"));
  const day = date && v.is(DayDate, date) ? date : null;
  return { date: day, after: day && url.searchParams.has("after") && Number.isSafeInteger(after) ? after : null };
}
