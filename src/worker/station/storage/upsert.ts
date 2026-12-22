/* Writing a row that may already be stored. One statement builder, so what happens to a
   stored row is named where the table is declared and never spelled out in SQL again. */
import type { Sql, SqlValue } from "./sql";

/** What a stored row becomes when a new one arrives for its key:
 *  replace: the new values · merge: the new values where they are known ·
 *  fill: the stored values, completed where they are missing · skip: it stays as it is. */
type Rule = "replace" | "merge" | "fill" | "skip";

const ASSIGN: Record<Exclude<Rule, "skip">, (table: string, column: string) => string> = {
  replace: (_, c) => `${c} = excluded.${c}`,
  merge: (t, c) => `${c} = COALESCE(excluded.${c}, ${t}.${c})`,
  fill: (t, c) => `${c} = COALESCE(${t}.${c}, excluded.${c})`,
};

function onConflict(table: string, columns: readonly string[], rule: Rule): string {
  if (rule === "skip") return "DO NOTHING";
  const set = `DO UPDATE SET ${columns.map((c) => ASSIGN[rule](table, c)).join(", ")}`;
  const missing = columns.map((c) => `(${table}.${c} IS NULL AND excluded.${c} IS NOT NULL)`);
  return rule === "fill" ? `${set} WHERE ${missing.join(" OR ")}` : set;
}

/** A writer for `columns` of `table`; it tells whether the row was inserted or changed. */
export function upsert<K extends string, C extends string>(table: string, key: K, columns: readonly C[], rule: Rule) {
  const all = [key, ...columns];
  // RETURNING, because changes() does not count an upsert's updates in Durable Object storage.
  const query = `INSERT INTO ${table} (${all.join(", ")}) VALUES (${all.map(() => "?").join(", ")})
    ON CONFLICT(${key}) ${onConflict(table, columns, rule)} RETURNING ${key}`;
  return (sql: Sql, row: Record<K | C, SqlValue>): boolean => sql.all(query, ...all.map((c) => row[c])).length > 0;
}
