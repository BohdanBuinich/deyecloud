/* What a reading says about the building now: one interpretation for the dashboard, the
   forecast, the bot and the alerts. */
import type { Reading } from "./contract";
import { freshness, type Freshness } from "./freshness";
import { batteryFlow, gridOn, type BatteryFlow } from "./power";

export interface BuildingStatus {
  freshness: Freshness;
  observedAt: number | null;
  /** Battery charge, %. */
  charge: number | null;
  /** Null when the reading cannot tell, or is old. */
  gridOn: boolean | null;
  /** Null when the battery idles, or its power is unknown or old. */
  flow: Exclude<BatteryFlow, "idle"> | null;
  loadW: number | null;
}

/** A stale reading keeps its charge, which changes slowly, but says nothing about power. */
export function getBuildingStatus(reading: Reading | null, now: number): BuildingStatus {
  const fresh = freshness(reading?.observedAt, now);
  const nothing = { charge: null, gridOn: null, flow: null, loadW: null };
  if (!reading || fresh === "unavailable") return { ...nothing, freshness: "unavailable", observedAt: null };
  const { observedAt, soc, battPower, usePower, gridPower, gridV } = reading;
  const charge = soc != null && soc >= 0 && soc <= 100 ? soc : null;
  if (fresh === "stale") return { ...nothing, freshness: "stale", observedAt, charge };
  const flow = batteryFlow(battPower ?? 0);
  return {
    freshness: "current",
    observedAt,
    charge,
    gridOn: gridOn({ grid_v: gridV, grid_power: gridPower, batt_power: battPower }),
    flow: flow === "idle" ? null : flow,
    loadW: usePower != null && usePower > 0 ? usePower : null,
  };
}
