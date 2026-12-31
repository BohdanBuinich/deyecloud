import { describe, expect, it } from "vitest";
import { decodeSamples } from "../../../shared/contract";
import { dayBounds } from "../../../shared/siteTime";
import { station } from "../../../../test/support/sql";
import type { StationEnv } from "../config";
import { readPatch } from "../history/read";
import { importRows } from "../history/transfer";
import { StationView } from "./view";

const ZONE = "Europe/Kyiv";
const [START, END] = dayBounds("2026-12-10", ZONE);
const NOW = START + 12 * 3600;
const ENV = { DEYE_STATION_ID: "1", BUILDING_NAME: "Будинок" } as StationEnv;
const sample = (ts: number, soc = 80) => ({ ts, use_power: 500, grid_power: 500, batt_power: -50, soc, grid_v: 230 });

function withSamples(...ts: number[]) {
  const sql = station();
  importRows(
    sql,
    "samples",
    ts.map((t) => sample(t)),
    ZONE,
    NOW,
  );
  return sql;
}

describe("readPatch", () => {
  it("sends the whole day when the page holds nothing", () => {
    const patch = readPatch(withSamples(START - 60, START, START + 180, END), "2026-12-10", ZONE);
    expect(decodeSamples(patch.samples).map((s) => s.ts)).toEqual([START, START + 180]);
    expect(patch).toMatchObject({ date: "2026-12-10", since: null, grid: [{ from: START, on: true }] });
  });

  it("sends the samples from the page's newest one on", () => {
    const patch = readPatch(withSamples(START, START + 180, START + 360), "2026-12-10", ZONE, START + 180);
    expect(patch.since).toBe(START + 180);
    expect(decodeSamples(patch.samples).map((s) => s.ts)).toEqual([START + 180, START + 360]);
  });
});

describe("StationView", () => {
  it("builds the status once and keeps it in a row for the next wake", () => {
    const sql = withSamples(NOW - 120);
    const status = new StationView(sql, ENV, ZONE).refresh(NOW);
    expect(status.station.name).toBe("Будинок");
    sql.run("UPDATE settings SET low_soc = 35");
    const woken = new StationView(sql, ENV, ZONE);
    expect(woken.current(NOW).lowSoc).toBe(status.lowSoc);
    expect(woken.refresh(NOW).lowSoc).toBe(35);
  });

  it("does not use a status another build kept", () => {
    const sql = station();
    sql.run("INSERT INTO live_status (id, build, status) VALUES (1, 'older', '{}')");
    expect(new StationView(sql, ENV, ZONE).current(NOW)).toMatchObject({ lowSoc: 20 });
  });

  it("builds the status on first use when none was kept", () => {
    expect(new StationView(station(), ENV, ZONE).current(NOW)).toMatchObject({ reading: null, lowSoc: 20 });
  });

  it("starts a page's patch after what it holds of today, else from the start", () => {
    const view = new StationView(station(), ENV, ZONE);
    expect(view.since(NOW, { date: "2026-12-10", after: NOW - 60 })).toBe(NOW - 60);
    expect(view.since(NOW, { date: "2026-12-09", after: NOW - 86_400 })).toBeNull();
    expect(view.since(NOW, { date: null, after: null })).toBeNull();
  });

  it("syncs with the build, the server's time, the status and today", () => {
    const sync = new StationView(withSamples(START, NOW - 60), ENV, ZONE).sync(NOW, NOW - 60);
    expect(sync).toMatchObject({
      t: "sync",
      build: "test",
      serverTime: NOW,
      day: { date: "2026-12-10", since: NOW - 60 },
    });
    expect(decodeSamples(sync.day!.samples)).toHaveLength(1);
    expect(new StationView(station(), ENV, ZONE).sync(NOW, null, false).day).toBeUndefined();
  });
});
