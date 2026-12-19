import { describe, it, expect, vi } from "vitest";
import { DatabaseSync } from "node:sqlite";

const SECRET = "account 0812345678 locked at https://eu1-developer.deyecloud.com";

async function fixture(pin: string | undefined) {
  vi.resetModules();
  const db = new DatabaseSync(":memory:");
  const DB = {
    prepare(sql: string) {
      const bind = (...args: any[]): any => ({
        bind,
        async first() { return db.prepare(sql).get(...args) ?? null; },
        async all() { return { results: db.prepare(sql).all(...args) }; },
        async run() { return { meta: db.prepare(sql).run(...args) }; },
      });
      return bind();
    },
    async batch(stmts: any[]) { const out = []; for (const s of stmts) out.push(await s.run()); return out; },
  };
  const worker = (await import("../index")).default as any;
  const env = { DB, ASSETS: { fetch: async () => new Response("x") }, APP_PIN: pin, DEYE_STATION_ID: "42", SESSION_SECRET: "a-test-secret-for-operator-sessions" };
  const req = (path: string, cookie?: string | null, method = "GET", body?: any) =>
    worker.fetch(new Request("https://t.invalid" + path, {
      method, headers: { ...(cookie ? { cookie } : {}), ...(body ? { "content-type": "application/json" } : {}) }, body: body && JSON.stringify(body),
    }), env, { waitUntil() {} }) as Promise<Response>;
  await req("/api/building/status");
  const now = Math.floor(Date.now() / 1000);
  const put = (k: string, v: string) => db.prepare("INSERT INTO meta (k,v) VALUES (?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").run(k, v);
  put("last_poll_error", JSON.stringify({ at: now, msg: SECRET }));
  put("deye_login_fails", "2");
  put("deye_login_fail_at", String(now));
  put("deye_login_fail_msg", SECRET);
  db.prepare("INSERT INTO samples (ts) VALUES (?)").run(now); // the summary line needs a sample
  const health = (cookie?: string | null) => req("/api/_health", cookie);
  const login = async () => {
    const r = await req("/api/login", null, "POST", { pin });
    expect(r.status).toBe(200);
    return r.headers.get("set-cookie")!.split(";")[0];
  };
  return { health, login };
}

describe("/api/_health error text", () => {
  it("does not expose diagnostics if operator access is unconfigured", async () => {
    const f = await fixture(undefined);
    expect((await f.health()).status).toBe(401);
  });
  it("PIN configured, guest: no raw error text", async () => {
    const f = await fixture("462817");
    expect((await f.health()).status).toBe(401);
  });
  it("PIN configured, signed in: full error text", async () => {
    const f = await fixture("462817");
    const j = await (await f.health(await f.login())).json() as { lastPollError: { msg: string }; deyeLogin: { lastError: string } };
    expect(j.lastPollError.msg).toBe(SECRET);
    expect(j.deyeLogin.lastError).toBe(SECRET);
  });
});
