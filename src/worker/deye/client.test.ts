import { bodyOf, urlOf } from "../../../test/support/fetch";
import * as v from "valibot";
import { describe, expect, it, vi } from "vitest";
import { station as freshStation } from "../../../test/support/sql";
import { Deye, type DeyeConfig } from "./client";
import { DeyeHold, DeyeRefusal, DeyeUnavailable } from "./errors";

const cfg: DeyeConfig = {
  baseUrl: "https://deye.test/v1.0", appId: "app", appSecret: "secret", email: "a@b.c", password: "pw", relay: null, stationId: 7,
};
const NOW = 1_797_000_000;
/** Any answer, as it came. */
const Any = v.looseObject({});

type Route = (url: string, init: RequestInit) => Response | Promise<Response>;
function fakeFetch(route: Route) {
  return vi.fn<typeof fetch>(async (url, init) => route(urlOf(url), init ?? {}));
}
const json = (body: unknown, status = 200) => Response.json(body, { status });
const tokenOk = (token = "T1") => json({ success: true, accessToken: token, expiresIn: 5_184_000 });

describe("Deye client", () => {
  // A token issued an hour ago is old enough that a suspected auth failure would log in again.
  async function answering(body: unknown, status: number) {
    const sql = freshStation();
    sql.run("UPDATE deye_auth SET token = 'T0', expires_at = ?, issued_at = ?", NOW + 86_400 * 30, NOW - 3600);
    const f = fakeFetch((url) => url.includes("/account/token") ? tokenOk("T1") : json(body, status));
    const deye = new Deye(cfg, sql, { fetch: f, now: () => NOW });
    const result: unknown = await deye.call("/config/battery", { deviceSn: "SN" }, Any).catch((error: unknown) => error);
    return { result, logins: f.mock.calls.filter(([u]) => urlOf(u).includes("/account/token")).length, login: deye.login.status() };
  }

  it("takes a rate limit or a server error for Deye being unavailable, not for a bad token", async () => {
    for (const status of [429, 500, 502, 503]) {
      const r = await answering({ success: false, msg: "busy" }, status);
      expect(r.logins, `HTTP ${status}`).toBe(0);
      expect(r.login.fails).toBe(0);
      expect(r.result).toBeInstanceOf(DeyeUnavailable);
    }
  });

  it("takes a refused permission for what it is, not for a bad token", async () => {
    const r = await answering({ success: false, code: "2101042", msg: "auth no operation permission" }, 200);
    expect(r.logins).toBe(0);
    expect(r.login.fails).toBe(0);
  });

  it("takes a wrong parameter, a missing device or a forbidden one for what it is", async () => {
    for (const [code, msg] of [["2101006", "invalid param"], ["2101007", "list too long"], ["2101027", "permission denied"], ["2101040", "device not found"]]) {
      const r = await answering({ success: false, code, msg }, 200);
      expect(r).toMatchObject({ result: { name: "DeyeRefusal", code }, logins: 0, login: { fails: 0 } });
    }
  });

  it("still logs in again when Deye says the token is bad", async () => {
    expect((await answering({ success: false, code: "2101019", msg: "token invalid" }, 200)).logins).toBe(1);
    expect((await answering({ success: false, msg: "unauthorized" }, 401)).logins).toBe(1);
  });

  it("logs in once and reuses the stored token", async () => {
    const sql = freshStation();
    const f = fakeFetch((url) => url.includes("/account/token") ? tokenOk() : json({ success: true, ok: 1 }));
    const deye = new Deye(cfg, sql, { fetch: f, now: () => NOW });
    await deye.call("/station/latest", {}, Any);
    const again = new Deye(cfg, sql, { fetch: f, now: () => NOW + 60 });
    await again.call("/station/latest", {}, Any);
    expect(f.mock.calls.filter(([u]) => urlOf(u).includes("/account/token"))).toHaveLength(1);
    const auth = f.mock.calls.find(([u]) => urlOf(u).endsWith("/station/latest"))![1]!.headers as Record<string, string>;
    expect(auth.Authorization).toBe("Bearer T1");
  });

  it("hashes the password and passes the app id", async () => {
    const sql = freshStation();
    const f = fakeFetch((url) => url.includes("/account/token") ? tokenOk() : json({ success: true }));
    await new Deye(cfg, sql, { fetch: f, now: () => NOW }).call("/station/latest", {}, Any);
    const [url, init] = f.mock.calls[0];
    expect(urlOf(url)).toBe("https://deye.test/v1.0/account/token?appId=app");
    const body = JSON.parse(bodyOf(init));
    expect(body.password).toMatch(/^[0-9a-f]{64}$/);
    expect(body.password).not.toBe("pw");
  });

  it("records a failed login and holds further logins", async () => {
    const sql = freshStation();
    const f = fakeFetch(() => json({ success: false, msg: "bad password" }));
    const deye = new Deye(cfg, sql, { fetch: f, now: () => NOW });
    await expect(deye.call("/station/latest", {}, Any)).rejects.toBeInstanceOf(DeyeHold);
    expect(deye.login.status()).toMatchObject({ fails: 1, msg: "bad password", holdUntil: NOW + 60 });
    await expect(new Deye(cfg, sql, { fetch: f, now: () => NOW + 30 }).call("/station/latest", {}, Any)).rejects.toThrow(/on hold 30s/);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("holds six hours when Deye says two attempts remain", async () => {
    const sql = freshStation();
    const f = fakeFetch(() => json({ success: false, msg: "2 attempts remaining" }));
    const deye = new Deye(cfg, sql, { fetch: f, now: () => NOW });
    await expect(deye.call("/x", {}, Any)).rejects.toBeInstanceOf(DeyeHold);
    expect(deye.login.status().holdUntil).toBe(NOW + 6 * 3600);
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
    const data = await new Deye(cfg, sql, { fetch: f, now: () => NOW }).call("/station/latest", {}, Any);
    expect(data).toMatchObject({ success: true, v: 1 });
    expect(calls).toBe(2);
    expect(sql.one("SELECT token, fails FROM deye_auth")).toEqual({ token: "NEW", fails: 0 });
  });

  it("does not re-login for an HTTP error on a young token", async () => {
    const sql = freshStation();
    sql.run("UPDATE deye_auth SET token='T', expires_at=?, issued_at=?", NOW + 9e6, NOW - 60);
    const f = fakeFetch(() => json({ success: false, msg: "server busy" }, 500));
    await expect(new Deye(cfg, sql, { fetch: f, now: () => NOW }).call("/station/latest", {}, Any)).rejects.toThrow("Deye /station/latest HTTP 500: server busy");
    expect(f.mock.calls.some(([u]) => urlOf(u).includes("/account/token"))).toBe(false);
  });

  it("switches to the relay after a CDN block and stays on it", async () => {
    const sql = freshStation();
    sql.run("UPDATE deye_auth SET token='T', expires_at=?, issued_at=?", NOW + 9e6, NOW - 60);
    const f = fakeFetch((url) => url.startsWith("https://relay.test")
      ? json({ success: true, via: "relay" })
      : new Response("<html><title>Blocked</title></html>", { status: 403, headers: { "content-type": "text/html" } }));
    const deye = new Deye({ ...cfg, relay: { url: "https://relay.test/", key: "k" } }, sql, { fetch: f, now: () => NOW });
    expect(await deye.call("/a", {}, Any)).toMatchObject({ via: "relay" });
    expect(await deye.call("/b", {}, Any)).toMatchObject({ via: "relay" });
    expect(f.mock.calls.map(([u]) => urlOf(u))).toEqual(["https://deye.test/v1.0/a", "https://relay.test/a", "https://relay.test/b"]);
    const relayHeaders = f.mock.calls[1][1]!.headers as Record<string, string>;
    expect(relayHeaders["x-relay-key"]).toBe("k");
  });

  it("reports a non-JSON answer without its body in the message", async () => {
    const sql = freshStation();
    sql.run("UPDATE deye_auth SET token='T', expires_at=?, issued_at=?", NOW + 9e6, NOW - 60);
    const f = fakeFetch(() => new Response("<html><title>Gateway Timeout</title>secret</html>", { status: 504, headers: { server: "nginx" } }));
    const error = await new Deye(cfg, sql, { fetch: f, now: () => NOW }).call("/station/latest", {}, Any).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DeyeUnavailable);
    expect(error).toMatchObject({ message: "Deye /station/latest HTTP 504 non-JSON (nginx)", detail: "Gateway Timeout" });
  });
});

describe("an answer of another shape", () => {
  it("names what is missing", async () => {
    const sql = freshStation();
    const f = fakeFetch((url) => url.includes("/account/token") ? tokenOk() : json({ success: true }));
    const deye = new Deye(cfg, sql, { fetch: f, now: () => NOW });
    await expect(deye.call("/station/device", {}, v.object({ deviceListItems: v.array(v.unknown()) }))).rejects.toThrow("Deye /station/device answered without deviceListItems");
  });
});

describe("pauses", () => {
  /** A client whose answers and clock the test sets. A new one each time, as after the object left memory. */
  function setup() {
    const sql = freshStation();
    sql.run("UPDATE deye_auth SET token='T', expires_at=?, issued_at=1", 4_000_000_000);
    const at = { now: NOW };
    let answer: Route = () => json({ success: true });
    const f = fakeFetch((url, init) => answer(url, init));
    const call = (path = "/station/latest") => new Deye(cfg, sql, { fetch: f, now: () => at.now }).call(path, {}, Any);
    return { f, at, call, answers: (route: Route) => { answer = route; } };
  }

  it("asks again the next minute, then after pauses that double up to five minutes", async () => {
    const { f, at, call, answers } = setup();
    answers(() => json({ msg: "busy" }, 503));
    const asked: number[] = [];
    for (let minute = 0; minute < 24; minute++) {
      const before = f.mock.calls.length;
      await expect(call()).rejects.toThrow(/HTTP 503: busy/);
      if (f.mock.calls.length > before) asked.push(minute);
      at.now += 60;
    }
    expect(asked).toEqual([0, 1, 3, 7, 12, 17, 22]);
  });

  it("pauses only the path that fails, and forgets it after an answer", async () => {
    const { f, at, call, answers } = setup();
    answers((url) => url.endsWith("/station/latest") ? json({}, 500) : json({ success: true }));
    await expect(call()).rejects.toBeInstanceOf(DeyeUnavailable);
    await expect(call()).rejects.toBeInstanceOf(DeyeHold);
    await expect(call("/device/latest")).resolves.toMatchObject({ success: true });
    at.now += 60;
    answers(() => json({ success: true }));
    await call();
    answers(() => json({}, 500));
    await expect(call()).rejects.toBeInstanceOf(DeyeUnavailable);
    at.now += 60;
    const before = f.mock.calls.length;
    await expect(call()).rejects.toBeInstanceOf(DeyeUnavailable);
    expect(f.mock.calls.length).toBe(before + 1);
  });

  it("stops every call when over the limit, for as long as Deye asks", async () => {
    const { at, call, answers } = setup();
    answers(() => Response.json({ msg: "too many requests" }, { status: 429, headers: { "Retry-After": "120" } }));
    await expect(call()).rejects.toMatchObject({ overLimit: true });
    answers(() => json({ success: true }));
    at.now += 119;
    await expect(call("/device/latest")).rejects.toMatchObject({ name: "DeyeHold", until: NOW + 120 });
    at.now += 1;
    await expect(call("/device/latest")).resolves.toMatchObject({ success: true });
  });

  it("counts calls that failed together once", async () => {
    const { at, call, answers } = setup();
    answers(() => json({}, 502));
    await Promise.allSettled([call(), call(), call()]);
    at.now += 60;
    answers(() => json({ success: true }));
    await expect(call()).resolves.toMatchObject({ success: true });
  });

  it("does not take an unavailable login for a refused one", async () => {
    const sql = freshStation();
    const deye = new Deye(cfg, sql, { fetch: fakeFetch(() => json({ msg: "busy" }, 503)), now: () => NOW });
    await expect(deye.call("/station/latest", {}, Any)).rejects.toBeInstanceOf(DeyeUnavailable);
    expect(deye.login.status().fails).toBe(0);
  });

  it("takes a refusal sent with a server error's status for a refusal", async () => {
    const { call, answers } = setup();
    answers(() => json({ success: false, code: "2101008", msg: "invalid param type" }, 500));
    await expect(call()).rejects.toBeInstanceOf(DeyeRefusal);
    await expect(call()).rejects.toBeInstanceOf(DeyeRefusal);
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
    const deye = new Deye(cfg, sql, { fetch: strictFetch, now: () => NOW });
    await expect(deye.call("/station/latest", {}, Any)).resolves.toMatchObject({ success: true });
  });
});

describe("request timeout", () => {
  it("leaves no timer behind once Deye answers", async () => {
    vi.useFakeTimers();
    try {
      const sql = freshStation();
      sql.run("UPDATE deye_auth SET token='T', expires_at=?, issued_at=?", 4_000_000_000, 1);
      let during = 0;
      const deye = new Deye(cfg, sql, { fetch: async () => { during = vi.getTimerCount(); return Response.json({ success: true }); }, now: () => NOW });
      await deye.call("/station/latest", {}, Any);
      expect(during).toBe(1); // the timeout is armed while the request runs
      expect(vi.getTimerCount()).toBe(0); // and cleared once Deye answers
    } finally { vi.useRealTimers(); }
  });
});
