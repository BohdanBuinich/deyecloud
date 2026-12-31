import { replayGrid } from "../grid/spans";
import type { Sql } from "../storage/sql";

/** Deletes samples and inverter history in [from, to]: readings stored while the logger replayed
 *  a frozen value. Without `confirm` it only counts them. Day totals are never touched. */
export function purge(
  sql: Sql,
  from: number,
  to: number,
  zone: string,
  now: number,
  { confirm }: { confirm: boolean },
) {
  const count = (table: string) =>
    sql.one<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table} WHERE ts BETWEEN ? AND ?`, from, to)!.n;
  const found = { from, to, samples: count("samples"), device_samples: count("device_samples") };
  if (!confirm) return { dryRun: true, ...found, days: [] };
  const days = sql.tx(() => {
    for (const table of ["samples", "device_samples"])
      sql.run(`DELETE FROM ${table} WHERE ts BETWEEN ? AND ?`, from, to);
    return replayGrid(sql, from, now, zone);
  });
  return { dryRun: false, ...found, days };
}
