import { describe, expect, it } from "vitest";
import { ALERT_AFTER_S, problems, type HealthFacts } from "./problems";

const NOW = 1_800_000_000;
const healthy: HealthFacts = {
  startedAt: NOW - 86_400,
  lastPollOk: NOW - 30,
  lastError: null,
  lastErrorAt: null,
  frozenSince: null,
  login: { holdUntil: null, msg: null },
};

describe("problems", () => {
  it("finds none while collections succeed", () => {
    expect(problems(healthy, NOW)).toEqual([]);
  });

  it("reports collection failing since the last success, and says why", () => {
    const failing = { ...healthy, lastPollOk: NOW - 900, lastError: "Deye HTTP 502", lastErrorAt: NOW - 20 };
    expect(problems(failing, NOW)).toEqual([
      { kind: "collection", since: NOW - 900, cause: "deye", detail: "Deye HTTP 502" },
    ]);
  });

  it("names a Deye login hold as the cause, with when it ends", () => {
    const held = {
      ...healthy,
      lastPollOk: NOW - 900,
      lastError: "on hold",
      lastErrorAt: NOW - 20,
      login: { holdUntil: NOW + 600, msg: "password error" },
    };
    expect(problems(held, NOW)).toEqual([
      { kind: "collection", since: NOW - 900, cause: "login", detail: "password error", until: NOW + 600 },
    ]);
  });

  it("counts a station that never collected from its start", () => {
    expect(problems({ ...healthy, lastPollOk: null, lastError: "x", lastErrorAt: NOW - 20 }, NOW)[0]).toMatchObject({
      kind: "collection",
      since: healthy.startedAt,
    });
  });

  it("does not report a single failed minute between successes", () => {
    expect(problems({ ...healthy, lastPollOk: NOW - 250, lastError: "timeout", lastErrorAt: NOW - 10 }, NOW)).toEqual(
      [],
    );
  });

  it("reports readings that stopped changing although Deye answers", () => {
    expect(problems({ ...healthy, frozenSince: NOW - 1800 }, NOW)).toEqual([{ kind: "frozen", since: NOW - 1800 }]);
  });

  it("reports a station that stopped trying, whatever the last outcome", () => {
    expect(problems({ ...healthy, lastPollOk: NOW - 600 }, NOW)).toEqual([{ kind: "stalled", since: NOW - 600 }]);
    expect(
      problems({ ...healthy, lastPollOk: NOW - 900, lastError: "x", lastErrorAt: NOW - 400 }, NOW).map((p) => p.kind),
    ).toEqual(["collection", "stalled"]);
    expect(problems({ ...healthy, lastPollOk: NOW - 200 }, NOW)).toEqual([]);
  });

  it("waits ALERT_AFTER_S before a problem is worth an alert", () => {
    expect(ALERT_AFTER_S).toBe(15 * 60);
  });
});
