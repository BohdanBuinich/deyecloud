import { describe, expect, it } from "vitest";
import type { Health } from "../../shared/contract";
import { healthView } from "./health";

const T = 1_800_000_000;
const base: Health = { ok: true, serverTime: T, build: "b", protocol: 2, problems: [], lastPollOk: T - 30, lastError: null, alerts: { recipients: 0, bot: true },
  battery: { cutoffSoc: 10, cutoffFrom: "default", deyeShutdown: null, deyeRefused: "auth no operation permission" } };

describe("healthView", () => {
  it("says all is well and that alerts reach nobody", () => {
    expect(healthView(base)).toEqual({ ok: true, lines: [], lastPollOk: T - 30, alerting: false, recipients: 0, cutoff: base.battery });
  });

  it("names each problem with when it started and why", () => {
    const v = healthView({ ...base, ok: false, alerts: { recipients: 2, bot: true }, problems: [
      { kind: "collection", since: T - 900, cause: "login", detail: "password error", until: T + 300 },
      { kind: "collection", since: T - 900, cause: "deye", detail: "HTTP 502" },
      { kind: "frozen", since: T - 1800 },
      { kind: "stalled", since: T - 600 },
    ] });
    expect(v.alerting).toBe(true);
    expect(v.lines).toEqual([
      { key: "health.login", since: T - 900, detail: "password error", until: T + 300 },
      { key: "health.deye", since: T - 900, detail: "HTTP 502" },
      { key: "health.frozen", since: T - 1800 },
      { key: "health.stalled", since: T - 600 },
    ]);
  });
});
