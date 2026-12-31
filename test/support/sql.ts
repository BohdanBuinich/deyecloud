/* Station storage for Node tests: the station's `Sql` on Node's built-in SQLite, so
   modules run their real SQL without the Workers runtime. Like Durable Object storage,
   it refuses PRAGMA and transaction statements. */
import { DatabaseSync } from "node:sqlite";
import { KYIV } from "../../src/shared/siteTime";
import { migrate } from "../../src/worker/station/storage/schema";
import type { Sql, SqlValue } from "../../src/worker/station/storage/sql";
import { NOW } from "./readings";

const REFUSED = /^\s*(PRAGMA|BEGIN|COMMIT|ROLLBACK|SAVEPOINT|RELEASE|ATTACH|VACUUM)\b/im;

function allowed(query: string): string {
  if (REFUSED.test(query)) throw new Error(`not authorized: SQLITE_AUTH (${query.trim().slice(0, 40)})`);
  return query;
}

function memorySql(): Sql {
  const db = new DatabaseSync(":memory:");
  let depth = 0;
  // Approximate: rows returned and rows changed.
  const counted = { since: 0, rowsRead: 0, rowsWritten: 0 };
  return {
    all: <T>(q: string, ...b: SqlValue[]) => {
      const r = db.prepare(allowed(q)).all(...b) as T[];
      counted.rowsRead += r.length;
      return r;
    },
    one: <T>(q: string, ...b: SqlValue[]) => {
      const r = (db.prepare(allowed(q)).get(...b) as T | undefined) ?? null;
      counted.rowsRead += r ? 1 : 0;
      return r;
    },
    run: (q: string, ...b: SqlValue[]) => {
      const n = Number(db.prepare(allowed(q)).run(...b).changes);
      counted.rowsWritten += n;
      return n;
    },
    exec: (q: string) => {
      db.exec(allowed(q));
    },
    usage: () => ({ ...counted, bytes: null }),
    tx<T>(fn: () => T): T {
      if (depth) return fn();
      depth++;
      db.exec("BEGIN");
      try {
        const out = fn();
        db.exec("COMMIT");
        return out;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      } finally {
        depth--;
      }
    },
  };
}

export const STATION = { id: "1", zone: KYIV } as const;

/** A migrated, empty station. */
export function station(now = NOW): Sql {
  const sql = memorySql();
  migrate(sql, STATION, now);
  return sql;
}

/** Three samples a minute apart, the middle one without mains. */
export const minuteOutage = (from: number) => [
  sampleOnMains(from),
  sampleOnMains(from + 60, 0),
  sampleOnMains(from + 120),
];

/** A stored sample of a building on mains; `volts` 0 is an outage, null an unknown voltage. */
export const sampleOnMains = (ts: number, volts: number | null = 230) => ({
  ts,
  gen_power: 0,
  use_power: 500,
  grid_power: 500,
  batt_power: -50,
  soc: 80,
  grid_v: volts,
});
