/* What a reading says about the building now: one interpretation for the dashboard, the
   bot and the alerts. */
import type { Reading } from "./contract";
import { freshness, type Freshness } from "./freshness";

export interface BuildingStatus {
  freshness: Freshness;
  observedAt: number | null;
  /** Battery charge, %. */
  charge: number | null;
  flow: "charging" | "discharging" | null;
  loadW: number | null;
}

/** Battery power below this is idling. */
const FLOW_W = 20;

const flowOf = (battPower: number | null): BuildingStatus["flow"] =>
  battPower == null || Math.abs(battPower) <= FLOW_W ? null : battPower > 0 ? "discharging" : "charging";

/** A stale reading keeps its charge, which changes slowly, but says nothing about power. */
export function getBuildingStatus(reading: Reading | null, now: number): BuildingStatus {
  const fresh = freshness(reading?.observedAt, now);
  if (!reading || fresh === "unavailable") {
    return { freshness: "unavailable", observedAt: null, charge: null, flow: null, loadW: null };
  }
  const { observedAt, soc, battPower, usePower } = reading;
  const charge = soc != null && soc >= 0 && soc <= 100 ? soc : null;
  if (fresh === "stale") return { freshness: "stale", observedAt, charge, flow: null, loadW: null };
  return { freshness: "current", observedAt, charge, flow: flowOf(battPower), loadW: usePower != null && usePower > 0 ? usePower : null };
}
