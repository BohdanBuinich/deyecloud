/* Station storage for tests: the same `Sql` interface the object uses, backed by
   Node's built-in SQLite so tests run real SQL without the Workers runtime. */
import { DatabaseSync } from "node:sqlite";
import { migrate } from "../schema";
import type { Sql, SqlValue } from "../sql";

export function memorySql(): Sql {
  const db = new DatabaseSync(":memory:");
  let depth = 0;
  const sql: Sql = {
    all: <T>(q: string, ...b: SqlValue[]) => db.prepare(q).all(...b) as T[],
    one: <T>(q: string, ...b: SqlValue[]) => (db.prepare(q).get(...b) as T | undefined) ?? null,
    run: (q: string, ...b: SqlValue[]) => Number(db.prepare(q).run(...b).changes),
    exec: (q: string) => { db.exec(q); },
    tx<T>(fn: () => T): T {
      if (depth) return fn();
      depth++;
      db.exec("BEGIN");
      try { const out = fn(); db.exec("COMMIT"); return out; }
      catch (error) { db.exec("ROLLBACK"); throw error; }
      finally { depth--; }
    },
  };
  return sql;
}

export const STATION = { id: "1", zone: "Europe/Kyiv" } as const;

export function freshStation(now = 1_797_000_000): Sql {
  const sql = memorySql();
  migrate(sql, STATION, now);
  return sql;
}
