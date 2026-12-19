/* Synchronous SQLite access for the station object. The object's storage and the
   tests' in-memory database both implement `Sql`, so every module that stores data
   runs the same SQL in production and in tests. */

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
}

export function fromStorage(storage: DurableObjectStorage): Sql {
  const db = storage.sql;
  let depth = 0;
  return {
    all: <T>(q: string, ...b: SqlValue[]) => db.exec(q, ...b).toArray() as T[],
    one: <T>(q: string, ...b: SqlValue[]) => (db.exec(q, ...b).toArray()[0] as T | undefined) ?? null,
    run(q: string, ...b: SqlValue[]) {
      db.exec(q, ...b).toArray();
      return Number(db.exec("SELECT changes() AS n").one().n);
    },
    exec(q: string) { db.exec(q); },
    tx<T>(fn: () => T): T {
      if (depth) return fn();
      depth++;
      try { return storage.transactionSync(fn); } finally { depth--; }
    },
  };
}
