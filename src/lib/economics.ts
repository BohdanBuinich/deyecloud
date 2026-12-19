import { economicsCopy } from "../locales/economics";
import { formatNumber } from "./locale";
import type { Settings } from "./settings";

// Any period's energy totals — day totals, or summed month/year/lifetime roll-ups.
export interface PeriodTotals { use?: number; buy?: number; sell?: number; gen?: number; }

// ฿ saved in a period = energy you used but didn't buy (covered by solar/battery)
// × your tariff, plus income from energy exported to the grid × your sell rate.
// Single source of truth — reused by Home, History sections, and Lifetime so the
// money figure can never drift between views.
//
// Grid-charged batteries: energy bought at night to charge the pack is inside
// `buy`, so when it is discharged later in the SAME period it is already netted
// out of (use − buy) — no double count. The only leak is at period boundaries
// (charged in one day, used the next), which averages out over a month/lifetime;
// the day view can be off by up to one battery-cycle's worth of kWh on such days.
// SIGNED: (use − buy) can be negative when the grid supplied more than the house
// used (battery charged from grid, or the daily counters straddle midnight); a
// negative result is a real net cost for the period, and clamping it to 0 would
export function savingsOf(t: PeriodTotals, s: Settings): number {
  const selfUsed = (t.use || 0) - (t.buy || 0);
  return selfUsed * s.rate + (t.sell || 0) * s.sellRate;
}
// Label + magnitude for a signed savings figure, so every screen words it the same.
export const savingsLabel = (saved: number, positive = economicsCopy.savings): { label: string; text: string; negative: boolean } =>
  saved < -0.5 ? { label: economicsCopy.netCost, text: "−" + formatMoney(-saved), negative: true } : { label: positive, text: formatMoney(saved), negative: false };

// CO₂ (kg) avoided ≈ solar generation × the configured grid emission factor.
export const co2Of = (genKwh: number, s?: Pick<Settings, "co2Factor">): number => Math.max(0, genKwh) * (s?.co2Factor ?? 0);

// A mature tree absorbs ~21 kg CO₂/year → a friendly trees-equivalent for the stat.
export const treesOf = (co2Kg: number): number => co2Kg / 21;

export const formatMoney = (n: number): string => {
  const amount = formatNumber(Math.round(Math.max(0, n)));
  return economicsCopy.money(amount);
};
