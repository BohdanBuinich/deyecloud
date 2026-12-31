import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NO_FORECAST, type Day, type Status } from "../../shared/contract";
import { storeOver } from "../app/storage";
import { loadSaved, save } from "./cache";
import { ServerClock } from "./clock";

const T = 1_797_789_000;
const status: Status = {
  reading: { observedAt: T, soc: 60, battPower: 500, usePower: 900, gridPower: 0, gridV: 0 },
  grid: { on: false, since: null },
  forecast: NO_FORECAST,
  lowSoc: 20,
  alarms: { count: 0, fault: false },
  station: { name: "Будинок", address: null },
};
const day: Day = {
  date: "2026-12-20",
  points: [{ ts: T, use_power: 900, grid_power: 0, batt_power: 500, soc: 60, grid_v: 0 }],
  grid: [{ from: T, to: T + 60, on: false }],
  totals: null,
};

function memory() {
  const data = new Map<string, string>();
  const area = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => {
      data.set(k, v);
    },
    removeItem: (k: string) => {
      data.delete(k);
    },
  };
  return { data, area, ...storeOver(() => area) };
}

/** A clock that runs `offset` seconds behind the server's. */
function clockAt(serverTime: number, offset = 0) {
  const clock = new ServerClock();
  clock.observe(serverTime, serverTime - offset);
  return clock;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(T * 1000);
});
afterEach(() => {
  vi.useRealTimers();
});

describe("saved station data", () => {
  it("round-trips the status and today", () => {
    const storage = memory();
    save(storage, clockAt(T), { status, day });
    expect(loadSaved(storage, new ServerClock())).toEqual({ status, day });
  });

  it("keeps the status but drops another day's samples", () => {
    const storage = memory();
    save(storage, clockAt(T), { status, day });
    vi.setSystemTime((T + 86_400) * 1000);
    expect(loadSaved(storage, new ServerClock())).toEqual({ status, day: null });
  });

  it("remembers how far off the phone's clock is, for a page opened offline", () => {
    const storage = memory(),
      opened = new ServerClock();
    save(storage, clockAt(T, 600), { status, day });
    loadSaved(storage, opened);
    expect(opened.now(T)).toBe(T + 600);
  });

  it("drops and removes data of an older format", () => {
    const storage = memory();
    storage.set("deye:station", JSON.stringify({ v: 3, status, day }));
    expect(loadSaved(storage, new ServerClock())).toBeNull();
    expect(storage.data.size).toBe(0);
  });

  it("survives unreadable, full or missing storage", () => {
    const storage = memory();
    storage.set("deye:station", "{not json");
    expect(loadSaved(storage, new ServerClock())).toBeNull();
    const full = storeOver(() => ({
      ...memory().area,
      setItem: () => {
        throw new Error("quota");
      },
    }));
    expect(() => save(full, clockAt(T), { status, day })).not.toThrow();
    expect(
      loadSaved(
        storeOver(() => {
          throw new Error("blocked");
        }),
        new ServerClock(),
      ),
    ).toBeNull();
  });
});
