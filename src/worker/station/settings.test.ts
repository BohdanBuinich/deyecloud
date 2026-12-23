import * as v from "valibot";
import { describe, expect, it } from "vitest";
import { station } from "../../../test/support/sql";
import { Settings } from "../../shared/contract";
import { readSettings, saveSettings } from "./settings";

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
