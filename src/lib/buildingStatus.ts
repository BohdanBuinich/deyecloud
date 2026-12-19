import type { Latest } from "./api";
import { STALE_AFTER_MIN } from "./config";
import { isFrozenReading, isObservationTimeValid } from "./freeze";
import { dateLocale, numberLocale } from "./locale";
import { KYIV } from "./siteTime";

export type BuildingReading = Pick<Latest, "observedAt" | "soc" | "socKnown" | "battPower" | "usePower">;

interface BuildingStatus {
  freshness: "current" | "stale" | "unavailable";
  observedAt: number | null;
  charge: number | null;
  flow: "charging" | "discharging" | null;
  loadW: number | null;
}

const kyivTime = new Intl.DateTimeFormat(dateLocale, {
  timeZone: KYIV, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
});
const percent = new Intl.NumberFormat(numberLocale, { maximumFractionDigits: 1 });

export function formatBuildingCharge(value: number): string {
  return percent.format(value);
}

export function formatBuildingTime(unixSeconds: number): string {
  return kyivTime.format(unixSeconds * 1000);
}

export function getBuildingStatus(reading: BuildingReading | null, now: number): BuildingStatus {
  const observedAt = reading?.observedAt;
  if (!reading || !isObservationTimeValid(observedAt, now)) {
    return { freshness: "unavailable", observedAt: null, charge: null, flow: null, loadW: null };
  }

  const charge = reading.socKnown === true && Number.isFinite(reading.soc) && reading.soc >= 0 && reading.soc <= 100
    ? reading.soc
    : null;
  if (isFrozenReading(observedAt, now, STALE_AFTER_MIN * 60).frozen) {
    return { freshness: "stale", observedAt, charge, flow: null, loadW: null };
  }

  const power = reading.battPower;
  const flow = Number.isFinite(power) ? power > 20 ? "discharging" : power < -20 ? "charging" : null : null;
  const loadW = Number.isFinite(reading.usePower) && reading.usePower > 0 ? reading.usePower : null;
  return { freshness: "current", observedAt, charge, flow, loadW };
}
