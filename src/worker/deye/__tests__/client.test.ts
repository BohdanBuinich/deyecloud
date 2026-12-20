import { describe, expect, it, vi } from "vitest";
import { freshStation } from "../../station/__tests__/helpers";
import { Deye, DeyeAuthHold, DeyeNonJsonError, type DeyeConfig } from "../client";

const cfg: DeyeConfig = {
  baseUrl: "https://deye.test/v1.0", appId: "app", appSecret: "secret", email: "a@b.c", password: "pw", stationId: 7,
};
const NOW = 1_797_000_000;

type Route = (url: string, init: RequestInit) => Response | Promise<Response>;
function fakeFetch(route: Route) {
  return vi.fn(async (url: string | URL | Request, init?: RequestInit) => route(String(url), init ?? {}));
}
const json = (body: unknown, status = 200) => Response.json(body, { status });
const tokenOk = (token = "T1") => json({ success: true, accessToken: token, expiresIn: 5_184_000 });

describe("Deye client", () => {
  it("logs in once and reuses the stored token", async () => {
    const sql = freshStation();
    const f = fakeFetch((url) => url.includes("/account/token") ? tokenOk() : json({ success: true, ok: 1 }));
    const deye = new Deye(cfg, sql, f, () => NOW);
    await deye.post("/station/latest", {});
    const again = new Deye(cfg, sql, f, () => NOW + 60);
    await again.post("/station/latest", {});
    expect(f.mock.calls.filter(([u]) => String(u).includes("/account/token"))).toHaveLength(1);
    const auth = f.mock.calls.find(([u]) => String(u).endsWith("/station/latest"))![1]!.headers as Record<string, string>;
    expect(auth.Authorization).toBe("Bearer T1");
  });

  it("hashes the password and passes the app id", async () => {
    const sql = freshStation();
    const f = fakeFetch((url) => url.includes("/account/token") ? tokenOk() : json({ success: true }));
    await new Deye(cfg, sql, f, () => NOW).post("/station/latest", {});
    const [url, init] = f.mock.calls[0];
    expect(String(url)).toBe("https://deye.test/v1.0/account/token?appId=app");
    const body = JSON.parse(String(init!.body));
    expect(body.password).toMatch(/^[0-9a-f]{64}$/);
    expect(body.password).not.toBe("pw");
  });

  it("records a failed login and holds further logins", async () => {
    const sql = freshStation();
    const f = fakeFetch(() => json({ success: false, msg: "bad password" }));
    const deye = new Deye(cfg, sql, f, () => NOW);
    await expect(deye.post("/station/latest", {})).rejects.toBeInstanceOf(DeyeAuthHold);
    expect(deye.loginStatus()).toMatchObject({ fails: 1, msg: "bad password", holdUntil: NOW + 60 });
    await expect(new Deye(cfg, sql, f, () => NOW + 30).post("/station/latest", {})).rejects.toThrow(/on hold 30s/);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("holds six hours when Deye says two attempts remain", async () => {
    const sql = freshStation();
    const f = fakeFetch(() => json({ success: false, msg: "2 attempts remaining" }));
    const deye = new Deye(cfg, sql, f, () => NOW);
    await expect(deye.post("/x", {})).rejects.toBeInstanceOf(DeyeAuthHold);
    expect(deye.loginStatus().holdUntil).toBe(NOW + 6 * 3600);
  });

  it("re-logs in when an old token is rejected and clears the failure record after success", async () => {
    const sql = freshStation();
    sql.run("UPDATE deye_auth SET token='OLD', expires_at=?, issued_at=?, fails=1, fail_at=?, fail_msg='x'", NOW + 9e6, NOW - 9000, NOW - 9000);
    let calls = 0;
    const f = fakeFetch((url, init) => {
      if (url.includes("/account/token")) return tokenOk("NEW");
      calls++;
      const auth = (init.headers as Record<string, string>).Authorization;
      return auth === "Bearer OLD" ? json({ success: false, code: 2101019, msg: "token invalid" }) : json({ success: true, v: 1 });
    });
    const data = await new Deye(cfg, sql, f, () => NOW).post("/station/latest", {});
    expect(data).toMatchObject({ success: true, v: 1 });
    expect(calls).toBe(2);
    expect(sql.one("SELECT token, fails FROM deye_auth")).toEqual({ token: "NEW", fails: 0 });
  });

  it("does not re-login for an HTTP error on a young token", async () => {
    const sql = freshStation();
    sql.run("UPDATE deye_auth SET token='T', expires_at=?, issued_at=?", NOW + 9e6, NOW - 60);
    const f = fakeFetch(() => json({ success: false, msg: "server busy" }, 500));
    const data = await new Deye(cfg, sql, f, () => NOW).post("/station/latest", {});
    expect(data).toMatchObject({ success: false, status: 500 });
    expect(f.mock.calls.some(([u]) => String(u).includes("/account/token"))).toBe(false);
  });

  it("switches to the relay after a CDN block and stays on it", async () => {
    const sql = freshStation();
    sql.run("UPDATE deye_auth SET token='T', expires_at=?, issued_at=?", NOW + 9e6, NOW - 60);
    const f = fakeFetch((url) => url.startsWith("https://relay.test")
      ? json({ success: true, via: "relay" })
      : new Response("<html><title>Blocked</title></html>", { status: 403, headers: { "content-type": "text/html" } }));
    const deye = new Deye({ ...cfg, relayUrl: "https://relay.test/" }, sql, f, () => NOW);
    expect(await deye.post("/a", {})).toMatchObject({ via: "relay" });
    expect(await deye.post("/b", {})).toMatchObject({ via: "relay" });
    expect(f.mock.calls.map(([u]) => String(u))).toEqual(["https://deye.test/v1.0/a", "https://relay.test/a", "https://relay.test/b"]);
    const relayHeaders = f.mock.calls[1][1]!.headers as Record<string, string>;
    expect(relayHeaders["x-relay-key"]).toMatch(/^[0-9a-f]{64}$/);
  });

  it("reports a non-JSON answer without its body in the message", async () => {
    const sql = freshStation();
    sql.run("UPDATE deye_auth SET token='T', expires_at=?, issued_at=?", NOW + 9e6, NOW - 60);
    const f = fakeFetch(() => new Response("<html><title>Gateway Timeout</title>secret</html>", { status: 504, headers: { server: "nginx" } }));
    const error = await new Deye(cfg, sql, f, () => NOW).post("/station/latest", {}).catch((e) => e);
    expect(error).toBeInstanceOf(DeyeNonJsonError);
    expect(error.message).toBe("Deye /station/latest HTTP 504 non-JSON (nginx)");
    expect(error.detail).toBe("Gateway Timeout");
  });
});

describe("fetch binding", () => {
  it("calls fetch as a plain function (Workers reject it called as a method)", async () => {
    const sql = freshStation();
    sql.run("UPDATE deye_auth SET token='T', expires_at=?, issued_at=?", 4_000_000_000, 1);
    function strictFetch(this: unknown) {
      if (this !== undefined && this !== globalThis) throw new TypeError("Illegal invocation");
      return Promise.resolve(Response.json({ success: true, stationDataItems: [] }));
    }
    const deye = new Deye(cfg, sql, strictFetch as unknown as typeof fetch, () => NOW);
    await expect(deye.post("/station/latest", {})).resolves.toMatchObject({ success: true });
  });
});

describe("request timeout", () => {
  it("leaves no timer behind once Deye answers", async () => {
    vi.useFakeTimers();
    try {
      const sql = freshStation();
      sql.run("UPDATE deye_auth SET token='T', expires_at=?, issued_at=?", 4_000_000_000, 1);
      let during = 0;
      const deye = new Deye(cfg, sql, (async () => { during = vi.getTimerCount(); return Response.json({ success: true }); }) as typeof fetch, () => NOW);
      await deye.post("/station/latest", {});
      expect(during).toBe(1); // the timeout is armed while the request runs
      expect(vi.getTimerCount()).toBe(0); // and cleared once Deye answers
    } finally { vi.useRealTimers(); }
  });
});
