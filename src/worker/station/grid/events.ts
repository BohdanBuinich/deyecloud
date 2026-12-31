/* The log of mains lost and restored. */
import type { PowerEvent } from "../../../shared/contract";
import { MINUTE_S } from "../../../shared/durations";
import { socNear } from "../storage/samples";
import type { Sql } from "../storage/sql";
import { spansFrom } from "./spans";

/** Mains lost and restored since `fromTs`, newest first. A restore carries how long mains was off. */
export function gridEvents(sql: Sql, fromTs: number): PowerEvent[] {
  const known = spansFrom(sql, fromTs);
  const events: PowerEvent[] = [];
  for (let i = 1; i < known.length; i++) {
    const a = known[i - 1],
      b = known[i];
    if (a.on === b.on || b.from < fromTs) continue;
    events.push(
      b.on
        ? { at: b.from, kind: "restored", soc: socNear(sql, b.from), offMin: Math.round((a.to - a.from) / MINUTE_S) }
        : { at: b.from, kind: "lost", soc: socNear(sql, b.from) },
    );
  }
  return events.reverse();
}
