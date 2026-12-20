import { describe, expect, it } from "vitest";
import { station } from "../../../../test/support/sql";
import { failed, FORGET_AFTER_S, GLOBAL_FAILS, holdFor, succeeded, waitFor } from "./pinGuard";

const NOW = 1_797_000_000;

describe("PIN guard", () => {
  it("lets three wrong PINs pass, then waits 5 s doubling to 15 minutes", () => {
    expect([1, 2, 3, 4, 5, 6, 20].map(holdFor)).toEqual([0, 0, 0, 5, 10, 20, 900]);
  });

  it("holds the client that guessed, not the others", () => {
    const sql = station();
    for (let i = 0; i < 5; i++) failed(sql, "stranger", NOW);
    expect(waitFor(sql, "stranger", NOW)).toBe(10);
    expect(waitFor(sql, "operator", NOW)).toBe(0);
  });

  it("forgets a client's wrong PINs an hour after the last one", () => {
    const sql = station();
    for (let i = 0; i < 10; i++) failed(sql, "stranger", NOW);
    expect(waitFor(sql, "stranger", NOW + 60)).toBeGreaterThan(0);
    expect(waitFor(sql, "stranger", NOW + FORGET_AFTER_S + 1)).toBe(0);
    expect(failed(sql, "stranger", NOW + FORGET_AFTER_S + 1)).toBe(0);
  });

  it("clears the count on the right PIN", () => {
    const sql = station();
    for (let i = 0; i < 5; i++) failed(sql, "operator", NOW);
    succeeded(sql, "operator");
    expect(waitFor(sql, "operator", NOW)).toBe(0);
    expect(failed(sql, "operator", NOW)).toBe(0);
  });

  it("holds everyone for 15 minutes when many addresses guess within an hour", () => {
    const sql = station();
    for (let i = 0; i < GLOBAL_FAILS; i++) failed(sql, `bot${i}`, NOW);
    expect(waitFor(sql, "operator", NOW + 60)).toBe(840);
    expect(waitFor(sql, "operator", NOW + FORGET_AFTER_S + 1)).toBe(0);
  });

  it("drops entries a day old", () => {
    const sql = station();
    failed(sql, "old", NOW);
    failed(sql, "new", NOW + 86_401);
    expect(sql.all("SELECT client FROM pin_guard")).toEqual([{ client: "new" }]);
  });
});
