/* A Deye client for Node tests whose answers come from `routes` (path → body, or a
   function of the request body). Its stored token is valid, so it never logs in.
   `calls` records the paths asked for. */
import { Deye } from "../../src/worker/deye/client";
import { NOW } from "./readings";
import type { Sql } from "../../src/worker/station/storage/sql";

export type DeyeRoutes = Record<string, unknown>;

export function fakeDeye(sql: Sql, routes: DeyeRoutes, clock: () => number = () => NOW) {
  sql.run("UPDATE deye_auth SET token = 'T', expires_at = ?, issued_at = ?", 4_000_000_000, 1);
  const calls: string[] = [];
  const fetchFn = (async (url: string | URL | Request, init?: RequestInit) => {
    const path = new URL(url instanceof Request ? url.url : url).pathname.replace(/^\/v1\.0/, "");
    calls.push(path);
    const route = routes[path];
    if (route === undefined) return Response.json({ success: false, msg: `no route ${path}` });
    const body: unknown = JSON.parse(typeof init?.body === "string" ? init.body : "{}");
    const answer = typeof route === "function" ? (route as (b: unknown) => unknown)(body) : route;
    if (answer instanceof Error) throw answer;
    return Response.json(answer);
  }) as typeof fetch;
  const deye = new Deye(
    { baseUrl: "https://deye.test/v1.0", appId: "a", appSecret: "s", email: "e", password: "p", stationId: 7 },
    sql,
    { fetch: fetchFn, now: clock },
  );
  return { deye, calls };
}
