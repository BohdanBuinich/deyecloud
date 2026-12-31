/* Synchronous SQLite access for the station object. The object's storage and the
   tests' in-memory database both implement `Sql`, so every module that stores data
   runs the same SQL in production and in tests. */
import { unixNow } from "../../../shared/durations";

export type SqlValue = string | number | null;

export interface Sql {
  all<T>(query: string, ...bindings: SqlValue[]): T[];
  one<T>(query: string, ...bindings: SqlValue[]): T | null;
  /** Runs one statement; returns the number of rows it changed. */
  run(query: string, ...bindings: SqlValue[]): number;
  /** Runs statements without bindings (schema). */
  exec(query: string): void;
  /** Runs `fn` in a transaction; nested calls join the outer one. */
  tx<T>(fn: () => T): T;
  /** Rows read and written since this object started (what the Free plan counts), and the database size. */
  usage(): Usage;
}

interface Usage {
  since: number;
  rowsRead: number;
  rowsWritten: number;
  bytes: number | null;
}

export function fromStorage(storage: DurableObjectStorage): Sql {
  const db = storage.sql;
  let depth = 0;
  const counted = { since: unixNow(), rowsRead: 0, rowsWritten: 0 };
  const rows = <T>(q: string, b: SqlValue[]): T[] => {
    const cursor = db.exec(q, ...b);
    const out = cursor.toArray() as T[];
    counted.rowsRead += cursor.rowsRead;
    counted.rowsWritten += cursor.rowsWritten;
    return out;
  };
  return {
    all: <T>(q: string, ...b: SqlValue[]) => rows<T>(q, b),
    one: <T>(q: string, ...b: SqlValue[]) => rows<T>(q, b)[0] ?? null,
    run(q: string, ...b: SqlValue[]) {
      rows(q, b);
      return Number(db.exec("SELECT changes() AS n").one().n);
    },
    exec(q: string) {
      rows(q, []);
    },
    usage: () => ({ ...counted, bytes: db.databaseSize }),
    tx<T>(fn: () => T): T {
      if (depth) return fn();
      depth++;
      try {
        return storage.transactionSync(fn);
      } finally {
        depth--;
      }
    },
  };
}
