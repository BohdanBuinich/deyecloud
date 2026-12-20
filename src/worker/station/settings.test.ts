import { describe, expect, it } from "vitest";
import { station } from "../../../test/support/sql";
import { cutoff, readSettings, updateSettings } from "./settings";

describe("cutoff", () => {
  it("takes Deye's shutdown level first, then the operator's, then 10 %", () => {
    expect(cutoff(15, 20)).toEqual({ cutoffSoc: 15, cutoffFrom: "deye" });
    expect(cutoff(null, 20)).toEqual({ cutoffSoc: 20, cutoffFrom: "operator" });
    expect(cutoff(undefined, null)).toEqual({ cutoffSoc: 10, cutoffFrom: "default" });
  });

  it("ignores a Deye value no inverter would use", () => {
    expect(cutoff(95, null)).toEqual({ cutoffSoc: 10, cutoffFrom: "default" });
  });
});

describe("settings", () => {
  it("stores the operator's cutoff and clears it when left empty", () => {
    const sql = station();
    expect(updateSettings(sql, { lowSoc: 25, cutoffSoc: 15 })).toMatchObject({ ok: true });
    expect(readSettings(sql)).toEqual({ capKwh: null, lowSoc: 25, cutoffSoc: 15, rate: null });
    updateSettings(sql, { lowSoc: 25, cutoffSoc: "" });
    expect(readSettings(sql).cutoffSoc).toBeNull();
  });

  it("refuses a cutoff outside 0–50 or with a fraction", () => {
    const sql = station();
    expect(updateSettings(sql, { cutoffSoc: 70 })).toEqual({ ok: false, errors: { cutoffSoc: "0–50" } });
    expect(updateSettings(sql, { cutoffSoc: 12.5 })).toMatchObject({ ok: false });
  });
});
