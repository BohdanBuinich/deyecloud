import { describe, expect, it } from "vitest";
import type { Day, Status } from "../../api/endpoints";
import { loadSnapshot, saveSnapshot } from "../cache";

const status = { reading: { observedAt: 1, soc: 50, socKnown: true, battPower: 0, usePower: 0 }, power: null,
  battery: { capKwh: null, floorSoc: null }, lowSoc: 20, station: { name: "Будинок", address: null } } as Status;
const day = (date: string): Day => ({ date, points: [], grid: [], totals: null });

function memory() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: (k: string) => { m.delete(k); }, m };
}

describe("saved snapshot", () => {
  it("comes back as saved, with today's day", () => {
    const s = memory();
    saveSnapshot(s, { status, day: day("2026-12-20") });
    expect(loadSnapshot(s, "2026-12-20")).toEqual({ status, day: day("2026-12-20") });
  });

  it("drops a day that is no longer today but keeps the status", () => {
    const s = memory();
    saveSnapshot(s, { status, day: day("2026-12-19") });
    expect(loadSnapshot(s, "2026-12-20")).toEqual({ status, day: null });
  });

  it("ignores missing, corrupt or foreign data, and works without storage", () => {
    const s = memory();
    expect(loadSnapshot(s, "2026-12-20")).toBeNull();
    s.m.set("deye:station", "{not json");
    expect(loadSnapshot(s, "2026-12-20")).toBeNull();
    s.m.set("deye:station", JSON.stringify({ v: 0, status }));
    expect(loadSnapshot(s, "2026-12-20")).toBeNull();
    s.m.set("deye:station", JSON.stringify({ v: 1, status: "x" }));
    expect(loadSnapshot(s, "2026-12-20")).toBeNull();
    expect(loadSnapshot(null, "2026-12-20")).toBeNull();
    expect(() => saveSnapshot(null, { status, day: null })).not.toThrow();
  });

  it("survives a full storage", () => {
    const full = { ...memory(), setItem: () => { throw new Error("QuotaExceededError"); } };
    expect(() => saveSnapshot(full, { status, day: null })).not.toThrow();
  });
});
