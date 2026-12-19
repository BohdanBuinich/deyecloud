// Data older than this (inverter's own lastUpdateTime) is flagged as stale in
// the UI. Deye/collector cadence is 5 min; 3 missed cycles is unambiguous.
export const STALE_AFTER_MIN = 15;
