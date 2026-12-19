/* What the page holds from the station's live socket: the status and today. A tick
   carries the samples from the newest stored minute on (a late sample can start
   earlier), so held samples from that point are replaced. A tick of another day
   means the page slept past midnight: it asks for a fresh snapshot. */
import type { Day, LiveMessage, Status } from "../api/endpoints";

export interface LiveState { status: Status | null; day: Day | null }

export function reduceLive(state: LiveState, msg: LiveMessage): { state: LiveState; resync: boolean } {
  if (msg.type !== "tick") return { state: { status: msg.status, day: msg.day }, resync: false };
  const held = state.day;
  if (!held || held.date !== msg.date) return { state: { status: msg.status, day: held }, resync: true };
  const from = msg.points[0]?.ts;
  const kept = from == null ? held.points : held.points.filter((p) => p.ts < from);
  return { state: { status: msg.status, day: { date: held.date, points: [...kept, ...msg.points], grid: msg.grid, totals: msg.totals } }, resync: false };
}
