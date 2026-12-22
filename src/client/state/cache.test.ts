import { describe, expect, it } from "vitest";
import type { Day, Status } from "../../shared/contract";
import { storeOver } from "../app/storage";
import { loadSaved, save } from "./cache";

const T = 1_797_789_000;
const status: Status = {
  reading: { observedAt: T, soc: 60, battPower: 500, usePower: 900, gridPower: 0, gridV: 0 },
  power: { at: T, on: false, since: null, sinceSoc: null, avgBattW: null, highBattW: null, fault: false, alerts: 0 },
  battery: { capKwh: 60, cutoffSoc: 10, cutoffFrom: "default" }, lowSoc: 20, station: { name: "Будинок", address: null },
};
const day: Day = { date: "2026-12-20", points: [{ ts: T, use_power: 900, grid_power: 0, batt_power: 500, soc: 60, grid_v: 0 }], grid: [{ from: T, to: T + 60, on: false }], totals: null };

function memory() {
  const data = new Map<string, string>();
  const area = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v); }, removeItem: (k: string) => { data.delete(k); } };
  return { data, area, ...storeOver(() => area) };
}

describe("saved station data", () => {
  it("round-trips the status and today", () => {
    const storage = memory();
    save(storage, { status, day });
    expect(loadSaved(storage, "2026-12-20")).toEqual({ status, day });
  });

  it("keeps the status but drops another day's samples", () => {
    const storage = memory();
    save(storage, { status, day });
    expect(loadSaved(storage, "2026-12-21")).toEqual({ status, day: null });
  });

  it("drops and removes data of an older format", () => {
    const storage = memory();
    storage.set("deye:station", JSON.stringify({ v: 1, status, day }));
    expect(loadSaved(storage, "2026-12-20")).toBeNull();
    expect(storage.data.size).toBe(0);
  });

  it("survives unreadable, full or missing storage", () => {
    const storage = memory();
    storage.set("deye:station", "{not json");
    expect(loadSaved(storage, "2026-12-20")).toBeNull();
    const full = storeOver(() => ({ ...memory().area, setItem: () => { throw new Error("quota"); } }));
    expect(() => save(full, { status, day })).not.toThrow();
    expect(loadSaved(storeOver(() => { throw new Error("blocked"); }), "2026-12-20")).toBeNull();
  });
});
