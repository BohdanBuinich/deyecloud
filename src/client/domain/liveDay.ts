/* Today's samples held by the page between status requests: the server sends only
   what is new (from the newest held sample on), or the whole day after an import. */
import type { DayDelta, DayHistory } from "../api/endpoints";

export interface LiveDay extends DayHistory { rev: string }
export interface DayRequest { date: string; after?: number; rev?: string }

export function dayRequest(held: LiveDay | null, date: string): DayRequest {
  const last = held?.date === date ? held.points[held.points.length - 1] : undefined;
  return last ? { date, after: last.ts, rev: held!.rev } : { date };
}

export function mergeDay(held: LiveDay | null, delta: DayDelta): LiveDay {
  const { date, rev, totals } = delta;
  if (delta.full || !held || held.date !== date) return { date, rev, points: delta.points, totals };
  const from = delta.points[0]?.ts;
  const kept = from == null ? held.points : held.points.filter((p) => p.ts < from);
  return { date, rev, points: [...kept, ...delta.points], totals };
}
