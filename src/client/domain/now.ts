/* What the Now screen says, derived from the live status. */
import { getBuildingStatus } from "../../shared/buildingStatus";
import { NO_FORECAST, type Forecast, type Status } from "../../shared/contract";
import { batteryPower } from "./energy";

/** Colour family of the state. Never the only signal: icons and words carry it too. */
type Tone = "ok" | "batt" | "low" | "stale";

export interface NowState {
  kind: "empty" | "stale" | "live";
  tone: Tone;
  soc: number | null;
  observedAt: number | null;
  gridOn: boolean | null;
  since: number | null; // when the current grid state began
  loadW: number | null;
  gridW: number | null; // + import
  battW: number | null; // + discharge / − charge
  forecast: Forecast;
  alarms: Status["alarms"];
}

const EMPTY: NowState = {
  kind: "empty",
  tone: "stale",
  soc: null,
  observedAt: null,
  gridOn: null,
  since: null,
  loadW: null,
  gridW: null,
  battW: null,
  forecast: NO_FORECAST,
  alarms: { count: 0, fault: false },
};

export function nowState(status: Status | null, now: number): NowState {
  const { freshness, observedAt, charge: soc, gridOn: measured } = getBuildingStatus(status?.reading ?? null, now);
  if (!status?.reading || freshness === "unavailable") return EMPTY;
  const {
    reading: { usePower, gridPower: gridW, battPower },
    grid,
    forecast,
    alarms,
    lowSoc,
  } = status;
  if (freshness === "stale") return { ...EMPTY, kind: "stale", soc, observedAt, gridOn: grid.on };

  const gridOn = measured ?? grid.on;
  const loadW = usePower == null ? null : Math.max(0, usePower);
  const low = soc != null && soc < lowSoc;
  return {
    kind: "live",
    tone: gridOn == null ? "stale" : gridOn ? "ok" : low ? "low" : "batt",
    soc,
    observedAt,
    gridOn,
    // The stored "since" is of the stored state: it says nothing when the reading shows another.
    since: grid.on === gridOn ? grid.since : null,
    loadW,
    gridW,
    battW: batteryPower(loadW, battPower, gridOn),
    forecast,
    alarms,
  };
}
