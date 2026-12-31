import { describe, expect, it } from "vitest";
import { fakeDeye } from "../../../../test/support/deye";
import { station as freshStation } from "../../../../test/support/sql";
import type { CertifiedDay } from "../../deye/history";
import { monthDiff, monthGaps, refreshMonth } from "./month";
import { importRows } from "./transfer";
import { KYIV } from "../../../shared/siteTime";
import { at } from "../../../../test/support/readings";

const NOW = at("2026-12-10T12:00:00+02:00");
const row = (day: string, gen: number, use = 40, buy = 10, sell = 0, charge = 12, discharge = 11): CertifiedDay => ({
  day,
  gen,
  use,
  buy,
  sell,
  charge,
  discharge,
});

describe("monthDiff", () => {
  it("rewrites an all-zero month-end row and small drifts", () => {
    const deye = [row("2026-06-29", 49.4, 73.1, 23.8), row("2026-06-30", 30.4, 45.5, 16.4, 0.1, 13.8, 12.6)];
    const stored = [row("2026-06-29", 49.4, 72.7, 23.4), row("2026-06-30", 0, 0, 0, 0, 0, 0)];
    expect(monthDiff(deye, stored, "2026-12-16").map((r) => r.day)).toEqual(["2026-06-29", "2026-06-30"]);
  });
  it("adds a missing day and leaves equal days alone", () => {
    expect(
      monthDiff([row("2026-07-01", 40), row("2026-07-02", 41.2)], [row("2026-07-02", 41.2000001)], "2026-12-16").map(
        (r) => r.day,
      ),
    ).toEqual(["2026-07-01"]);
  });
  it("never writes an all-zero placeholder and skips today", () => {
    expect(monthDiff([row("2026-06-02", 0, 0, 0, 0, 0, 0)], [row("2026-06-02", 1.1)], "2026-12-16")).toEqual([]);
    expect(monthDiff([row("2026-12-16", 5), row("2026-12-15", 29.3)], [], "2026-12-16").map((r) => r.day)).toEqual([
      "2026-12-15",
    ]);
  });
});

describe("monthGaps", () => {
  const zero = row("2026-06-30", 0, 0, 0, 0, 0, 0);
  const june = (n: number) => Array.from({ length: n }, (_, i) => row(`2026-06-${String(i + 1).padStart(2, "0")}`, 40));
  it("counts a day without Deye's real figures as a gap", () => {
    expect(monthGaps(june(29), [...june(29), zero], "2026-06", "2026-12-16")).toEqual(["2026-06-30"]);
    expect(monthGaps(june(30), [zero], "2026-06", "2026-12-16")).toEqual([]);
    expect(monthGaps(june(29), [row("2026-06-30", 30.1)], "2026-06", "2026-12-16")).toEqual(["2026-06-30"]);
  });
  it("starts at the first known day and stops before today", () => {
    expect(monthGaps(june(30).slice(2), june(30).slice(2), "2026-06", "2026-12-16")).toEqual([]);
    expect(monthGaps([row("2026-12-01", 40)], [], "2026-12", "2026-12-03")).toEqual(["2026-12-02"]);
    expect(monthGaps([], [row("2026-06-29", 49)], "2026-06", "2026-12-16")).toEqual(["2026-06-29", "2026-06-30"]);
  });
});

describe("refreshMonth", () => {
  it("writes the differing days only when asked to", async () => {
    const sql = freshStation();
    const items = [1, 2].map((d) => ({
      year: 2026,
      month: 11,
      day: d,
      generationValue: 0,
      consumptionValue: 10 + d,
      purchaseValue: 5,
      gridValue: 0,
      chargeValue: 1,
      dischargeValue: 1,
    }));
    const { deye } = fakeDeye(sql, { "/station/history": { success: true, stationDataItems: items } });
    importRows(
      sql,
      "daily",
      [
        {
          day: "2026-11-01",
          gen: 0,
          use: 11,
          buy: 5,
          sell: 0,
          charge: 1,
          discharge: 1,
          outage_min: 5,
          known_min: 1440,
        },
      ],
      KYIV,
      NOW,
    );
    const dry = await refreshMonth(sql, deye, "2026-11", "2026-12-10", { write: false });
    expect(dry.changes.map((c) => c.day)).toEqual(["2026-11-02"]);
    expect(sql.one("SELECT COUNT(*) AS n FROM daily WHERE day LIKE '2026-11%'")).toEqual({ n: 1 });
    await refreshMonth(sql, deye, "2026-11", "2026-12-10", { write: true });
    expect(sql.one("SELECT use, outage_min FROM daily WHERE day = '2026-11-02'")).toEqual({
      use: 12,
      outage_min: null,
    });
    expect(sql.one("SELECT outage_min FROM daily WHERE day = '2026-11-01'")).toEqual({ outage_min: 5 });
  });
});
