/* Whether mains is there now, and since when. */
import type { Status } from "../../../shared/contract";
import { MINUTE_S } from "../../../shared/durations";
import type { Sql } from "../storage/sql";
import { newestSpans } from "./spans";

/** A stretch broken by an unknown gap longer than this starts again. */
const BRIDGED_S = 30 * MINUTE_S;
/** Spans read: a few answer nearly always, more only when one state came in many pieces. */
const FEW = 20,
  MANY = 500;

/** The newest known state and where its run began: spans of one state with short gaps
 *  between them count as one. */
export function gridNow(sql: Sql): Status["grid"] {
  for (const limit of [FEW, MANY]) {
    const spans = newestSpans(sql, limit);
    if (!spans.length) break;
    const { on } = spans[0];
    // Newest first: the run ends where the next older span is of the other state, or too far back.
    const end = spans.findIndex((span, i) => spans[i + 1]?.on !== on || span.from - spans[i + 1].to > BRIDGED_S);
    if (end + 1 < spans.length || spans.length < limit || limit === MANY) return { on, since: spans[end].from };
  }
  return { on: null, since: null };
}
