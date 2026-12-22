import * as v from "valibot";
import { describe, expect, it } from "vitest";
import { station } from "../../../test/support/sql";
import { Settings } from "../../shared/contract";
import { cutoff, readSettings, saveSettings } from "./settings";

describe("cutoff", () => {
  it("takes Deye's shutdown level first, then the operator's, then 10 %", () => {
    expect(cutoff(15, 20)).toEqual({ cutoffSoc: 15, cutoffFrom: "deye" });
    expect(cutoff(null, 20)).toEqual({ cutoffSoc: 20, cutoffFrom: "operator" });
    expect(cutoff(null, null)).toEqual({ cutoffSoc: 10, cutoffFrom: "default" });
  });

  it("ignores a Deye value no inverter would use", () => {
    expect(cutoff(95, null)).toEqual({ cutoffSoc: 10, cutoffFrom: "default" });
  });
});

describe("settings", () => {
  const settings: Settings = { capKwh: 15.5, lowSoc: 25, cutoffSoc: 15, rate: 4.32 };

  it("returns what was saved, cleared fields included", () => {
    const sql = station();
    expect(readSettings(sql)).toEqual({ capKwh: null, lowSoc: 20, cutoffSoc: null, rate: null });
    saveSettings(sql, settings);
    expect(readSettings(sql)).toEqual(settings);
    saveSettings(sql, { ...settings, cutoffSoc: null });
    expect(readSettings(sql).cutoffSoc).toBeNull();
  });

  it("accepts only values in range, whole percents and every field", () => {
    expect(v.is(Settings, settings)).toBe(true);
    for (const wrong of [{ cutoffSoc: 70 }, { cutoffSoc: 12.5 }, { lowSoc: null }, { capKwh: 0 }, { rate: "4" }]) {
      expect(v.is(Settings, { ...settings, ...wrong })).toBe(false);
    }
  });
});
