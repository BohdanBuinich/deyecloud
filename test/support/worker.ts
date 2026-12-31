/* Helpers for tests that run in the Workers runtime against the real Worker and station. */
import { runInDurableObject } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import type { Sync } from "../../src/shared/contract";
import type { Station } from "../../src/worker/station/Station";
import type { Sql } from "../../src/worker/station/storage/sql";

export const ORIGIN = "https://station.test";
export const PIN = "123456";

export const call = (path: string, init?: RequestInit) => exports.default.fetch(new Request(`${ORIGIN}${path}`, init));

/** The station object the Worker routes to. */
export const stationStub = () =>
  (env as unknown as { STATION: DurableObjectNamespace<Station> }).STATION.getByName("1");

/** Confine access to the station's private database to the Workers test harness. */
export function withStationSql<T>(fn: (sql: Sql) => T | Promise<T>): Promise<T> {
  return runInDurableObject(stationStub(), (station: Station) => fn(station["sql"]));
}

interface Socket {
  ws: WebSocket;
  next(): Promise<Sync>;
  closed: Promise<number>;
}

/** Opens the live socket like a page does and collects what it receives. */
export async function openSocket(query = "", headers: Record<string, string> = {}): Promise<Socket> {
  const res = await call(`/api/live${query}`, { headers: { Upgrade: "websocket", Origin: ORIGIN, ...headers } });
  const ws = res.webSocket;
  if (!ws) throw new Error(`no socket: ${res.status} ${await res.text()}`);
  ws.accept();
  const queue: Sync[] = [];
  const waiting: ((m: Sync) => void)[] = [];
  ws.addEventListener("message", (e) => {
    const msg = JSON.parse(String(e.data)) as Sync;
    const w = waiting.shift();
    if (w) w(msg);
    else queue.push(msg);
  });
  const closed = new Promise<number>((resolve) => ws.addEventListener("close", (e) => resolve(e.code)));
  const next = () =>
    queue.length ? Promise.resolve(queue.shift()!) : new Promise<Sync>((resolve) => waiting.push(resolve));
  return { ws, next, closed };
}

/** Signs in with the PIN; returns the session cookie. */
export async function signIn(address = "203.0.113.1"): Promise<string> {
  const res = await call("/api/login", {
    method: "POST",
    headers: { "Content-Type": "application/json", "CF-Connecting-IP": address },
    body: JSON.stringify({ pin: PIN }),
  });
  if (!res.ok) throw new Error(`sign-in failed: ${res.status}`);
  return res.headers.get("Set-Cookie")!.split(";")[0];
}
