/* What the "Зараз" screen says, derived from the live status. Pure: tested. */
import type { Status } from "../api/endpoints";
import { getBuildingStatus } from "../../shared/buildingStatus";
import { forecast, type Forecast } from "../../shared/forecast";
import { gridOn } from "../../shared/power";
import { DEFAULT_CUTOFF_SOC } from "../../shared/contract";

/** Colour family of the state. Never the only signal: icons and words carry it too. */
export type Tone = "ok" | "batt" | "low" | "stale";

export interface NowState {
  kind: "empty" | "stale" | "live";
  tone: Tone;
  soc: number | null;
  observedAt: number | null;
  gridOn: boolean | null;
  since: number | null;      // when the current grid state began
  sinceSoc: number | null;
  loadW: number | null;
  gridW: number | null;      // + import
  battW: number | null;      // + discharge / − charge (instant)
  forecast: Forecast;
  /** The charge the forecast counts down to. */
  cutoffSoc: number;
  lowSoc: number;
  fault: boolean;
  alerts: number;
}

const DEFAULT_LOW_SOC = 20;

export function nowState(st: Status | null, now: number): NowState {
  const lowSoc = st?.lowSoc ?? DEFAULT_LOW_SOC;
  const empty: NowState = { kind: "empty", tone: "stale", soc: null, observedAt: null, gridOn: null, since: null, sinceSoc: null, loadW: null, gridW: null, battW: null, forecast: {}, cutoffSoc: st?.battery.cutoffSoc ?? DEFAULT_CUTOFF_SOC, lowSoc, fault: false, alerts: 0 };
  const r = st?.reading ?? null;
  const s = getBuildingStatus(r, now);
  if (!st || !r || s.freshness === "unavailable") return empty;
  const p = st.power;
  const soc = s.charge;
  if (s.freshness === "stale") return { ...empty, kind: "stale", soc, observedAt: s.observedAt, gridOn: p?.on ?? null };

  const on = gridOn({ grid_v: r.gridV ?? null, grid_power: r.gridPower ?? null, batt_power: r.battPower }) ?? p?.on ?? null;
  const battW = Number.isFinite(r.battPower) ? r.battPower : null;
  const loadW = r.usePower != null && Number.isFinite(r.usePower) ? Math.max(0, r.usePower) : null;
  // The cron's "since" describes the same state only when both agree.
  const since = p && p.on === on ? p.since : null;
  const f = on == null ? {} : forecast({ soc, capKwh: st.battery.capKwh, cutoffSoc: st.battery.cutoffSoc, avgBattW: p?.avgBattW ?? battW, highBattW: p?.highBattW ?? null, loadW, gridOn: on, now });
  const tone: Tone = on === false ? (soc != null && soc < lowSoc ? "low" : "batt") : on ? "ok" : "stale";
  return {
    ...empty, kind: "live", tone, soc, observedAt: s.observedAt, gridOn: on, since, sinceSoc: since != null ? p!.sinceSoc : null,
    loadW, gridW: r.gridPower ?? null, battW, forecast: f, fault: !!p?.fault, alerts: p?.alerts ?? 0,
  };
}
