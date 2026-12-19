import { STALE_AFTER_MIN } from "./config";
import { isFrozenReading, isObservationTimeValid } from "./freeze";
import { localeSettings } from "./locales/config";
import { KYIV } from "./siteTime";

export interface BuildingReading {
  observedAt?: number | null; // the inverter's own measurement time (unix s)
  soc: number;
  socKnown?: boolean;         // false = no SOC reported (soc is then a 0 placeholder)
  battPower: number | null;   // W, + discharge / − charge
  usePower: number | null;    // W, building load
  gridPower?: number | null;  // W, + import / − export
  gridV?: number | null;      // highest grid phase voltage at the same poll, when reported
}

interface BuildingStatus {
  freshness: "current" | "stale" | "unavailable";
  observedAt: number | null;
  charge: number | null;
  flow: "charging" | "discharging" | null;
  loadW: number | null;
}

const botLocale = localeSettings.uk.intl;
const kyivTime = new Intl.DateTimeFormat(botLocale, {
  timeZone: KYIV, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
});
const percent = new Intl.NumberFormat(botLocale, { maximumFractionDigits: 1 });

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
  const flow = power != null && Number.isFinite(power) ? power > 20 ? "discharging" : power < -20 ? "charging" : null : null;
  const loadW = reading.usePower != null && Number.isFinite(reading.usePower) && reading.usePower > 0 ? reading.usePower : null;
  return { freshness: "current", observedAt, charge, flow, loadW };
}
