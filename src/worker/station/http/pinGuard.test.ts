import { describe, expect, it } from "vitest";
import { NOW } from "../../../../test/support/readings";
import { station } from "../../../../test/support/sql";
import { clearFailures, FORGET_AFTER_S, GLOBAL_FAILS, holdFor, recordFailure, waitFor } from "./pinGuard";

describe("PIN guard", () => {
  it("lets three wrong PINs pass, then waits 5 s doubling to 15 minutes", () => {
    expect([1, 2, 3, 4, 5, 6, 20].map(holdFor)).toEqual([0, 0, 0, 5, 10, 20, 900]);
  });

  it("holds the client that guessed, not the others", () => {
    const sql = station();
    for (let i = 0; i < 5; i++) recordFailure(sql, "stranger", NOW);
    expect(waitFor(sql, "stranger", NOW)).toBe(10);
    expect(waitFor(sql, "operator", NOW)).toBe(0);
  });

  it("forgets a client's wrong PINs an hour after the last one", () => {
    const sql = station();
    for (let i = 0; i < 10; i++) recordFailure(sql, "stranger", NOW);
    expect(waitFor(sql, "stranger", NOW + 60)).toBeGreaterThan(0);
    expect(waitFor(sql, "stranger", NOW + FORGET_AFTER_S + 1)).toBe(0);
    expect(recordFailure(sql, "stranger", NOW + FORGET_AFTER_S + 1)).toBe(0);
  });

  it("clears the count on the right PIN", () => {
    const sql = station();
    for (let i = 0; i < 5; i++) recordFailure(sql, "operator", NOW);
    clearFailures(sql, "operator");
    expect(waitFor(sql, "operator", NOW)).toBe(0);
    expect(recordFailure(sql, "operator", NOW)).toBe(0);
  });

  it("holds everyone while 100 wrong PINs fall within 15 minutes, and not longer", () => {
    const sql = station();
    for (let i = 0; i < GLOBAL_FAILS; i++) recordFailure(sql, `bot${i}`, NOW);
    expect(waitFor(sql, "operator", NOW + 60)).toBe(840);
    expect(waitFor(sql, "operator", NOW + 901)).toBe(0);
  });

  it("never holds the operator because one stranger keeps guessing", () => {
    const sql = station();
    for (let t = NOW; t < NOW + 48 * 3600; t += Math.max(1, waitFor(sql, "stranger", t))) {
      if (waitFor(sql, "stranger", t) === 0) recordFailure(sql, "stranger", t);
      expect(waitFor(sql, "operator", t)).toBe(0);
    }
  });

  it("keeps no wrong PIN longer than it counts", () => {
    const sql = station();
    recordFailure(sql, "old", NOW);
    recordFailure(sql, "new", NOW + FORGET_AFTER_S);
    expect(sql.all("SELECT client FROM pin_failures")).toEqual([{ client: "new" }]);
  });
});
