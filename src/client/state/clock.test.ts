import type { Status } from "../../shared/contract";
import { describe, expect, it } from "vitest";
import { nowState } from "../domain/now";
import { ServerClock } from "./clock";

const SERVER = 1_790_000_000;

describe("ServerClock", () => {
  it("reads the phone clock until the server has spoken", () => {
    expect(new ServerClock().now(SERVER - 42)).toBe(SERVER - 42);
  });

  it("follows the server's time once it is known", () => {
    const clock = new ServerClock();
    clock.observe(SERVER, SERVER - 180);       // the phone runs 3 minutes slow
    expect(clock.now(SERVER - 180 + 30)).toBe(SERVER + 30);
    clock.observe(SERVER + 600, SERVER + 1600); // now 16 minutes fast
    expect(clock.now(SERVER + 1600)).toBe(SERVER + 600);
  });

  it("ignores a time that is not a number", () => {
    const clock = new ServerClock();
    clock.observe(Number.NaN, SERVER);
    expect(clock.now(SERVER)).toBe(SERVER);
  });

  it("keeps a reading 90 s old current on a phone whose clock is off", () => {
    const status: Status = {
      reading: { observedAt: SERVER - 90, soc: 60, socKnown: true, battPower: 500, usePower: 900, gridPower: 0, gridV: 0 },
      power: { at: SERVER - 90, on: false, since: SERVER - 3600, sinceSoc: 80, avgBattW: 500, highBattW: null, fault: false, alerts: 0 },
      battery: { capKwh: 60, cutoffSoc: 10, cutoffFrom: "default" }, lowSoc: 20, station: { name: null, address: null },
    };
    for (const skew of [-180, 600, 16 * 60]) {
      const clock = new ServerClock();
      clock.observe(SERVER, SERVER + skew);
      expect(nowState(status, clock.now(SERVER + skew)).kind).toBe("live");
    }
  });
});
