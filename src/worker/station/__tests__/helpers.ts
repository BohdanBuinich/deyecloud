/* Station storage for tests: the same `Sql` interface the object uses, backed by
   Node's built-in SQLite so tests run real SQL without the Workers runtime. */
import { DatabaseSync } from "node:sqlite";
import { migrate } from "../schema";
import type { Sql, SqlValue } from "../sql";
import { Deye } from "../../deye/client";

/** Durable Object storage refuses PRAGMA (other than a few read-only ones) and
 *  transaction statements; the test database refuses them the same way. */
function allowed(q: string): string {
  if (/^\s*(PRAGMA|BEGIN|COMMIT|ROLLBACK|SAVEPOINT|RELEASE|ATTACH|VACUUM)\b/im.test(q)) throw new Error(`not authorized: SQLITE_AUTH (${q.trim().slice(0, 40)})`);
  return q;
}

export function memorySql(): Sql {
  const db = new DatabaseSync(":memory:");
  let depth = 0;
  // Approximate counts: rows returned and rows changed.
  const counted = { since: Math.floor(Date.now() / 1000), rowsRead: 0, rowsWritten: 0 };
  const sql: Sql = {
    all: <T>(q: string, ...b: SqlValue[]) => { const r = db.prepare(allowed(q)).all(...b) as T[]; counted.rowsRead += r.length; return r; },
    one: <T>(q: string, ...b: SqlValue[]) => { const r = (db.prepare(allowed(q)).get(...b) as T | undefined) ?? null; counted.rowsRead += r ? 1 : 0; return r; },
    run: (q: string, ...b: SqlValue[]) => { const n = Number(db.prepare(allowed(q)).run(...b).changes); counted.rowsWritten += n; return n; },
    exec: (q: string) => { db.exec(allowed(q)); },
    usage: () => ({ ...counted, bytes: null }),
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

/* A Deye client whose answers come from `routes` (path → body, or a function of the request body).
   The stored token is valid, so no login happens. `calls` records the paths asked for. */
export type DeyeRoutes = Record<string, unknown | ((body: any) => unknown)>;
export function fakeDeye(sql: Sql, routes: DeyeRoutes, clock: () => number = () => 1_797_000_000) {
  sql.run("UPDATE deye_auth SET token='T', expires_at=?, issued_at=?", 4_000_000_000, 1);
  const calls: string[] = [];
  const fetchFn = (async (url: string | URL | Request, init?: RequestInit) => {
    const path = new URL(String(url)).pathname.replace(/^\/v1\.0/, "");
    calls.push(path);
    const route = routes[path];
    if (route === undefined) return Response.json({ success: false, msg: `no route ${path}` });
    const body = JSON.parse(String(init?.body ?? "{}"));
    const answer = typeof route === "function" ? (route as (b: any) => unknown)(body) : route;
    if (answer instanceof Error) throw answer;
    return Response.json(answer);
  }) as typeof fetch;
  const deye = new Deye({ baseUrl: "https://deye.test/v1.0", appId: "a", appSecret: "s", email: "e", password: "p", stationId: 7 },
    sql, fetchFn, clock);
  return { deye, calls };
}
