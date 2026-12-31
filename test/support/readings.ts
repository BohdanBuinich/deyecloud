/* Times and readings the tests share. */
import type { Sample } from "../../src/shared/power";

/** 2026-12-11 16:40 in Kyiv. */
export const NOW = 1_797_000_000;
export const at = (iso: string): number => Date.parse(iso) / 1000;

/** 2025-12-19 00:00 in Kyiv. */
export const MIDNIGHT = 1_766_095_200;
/** A sample `min` minutes after it, on mains. */
export const sampleAt = (min: number, over: Partial<Sample> = {}): Sample => ({
  ts: MIDNIGHT + min * 60,
  use_power: 1000,
  grid_power: 1000,
  batt_power: 0,
  soc: 100,
  grid_v: 230,
  ...over,
});

/** What Deye says of the station itself. */
export const stationLatest = (time: number, over: object = {}) => ({
  at: time,
  genPower: 0,
  usePower: 800,
  gridPower: 800,
  battPower: 0,
  soc: 90,
  ...over,
});
