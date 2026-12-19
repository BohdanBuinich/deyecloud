import { useEffect, useState } from "react";
import { getSettings, saveSettings as apiSave, type RawSettings } from "./api";

// Resolved user economics. `systemCost` is optional (null = not entered → no payback).
export interface Settings { rate: number; sellRate: number; systemCost: number | null; co2Factor: number; tariffCurrency?: string; }
export const DEFAULT_SETTINGS: Settings = { rate: 0, sellRate: 0, systemCost: null, co2Factor: 0 };
export const TARIFF_CURRENCY = "UAH";
export const hasTariff = (s: Settings) => s.tariffCurrency === TARIFF_CURRENCY && s.rate > 0;

// Keep only known, well-typed keys so nothing odd is ever merged or persisted.
export function settingsInHryvnia(o: RawSettings | null | undefined): RawSettings {
  if (o?.tariffCurrency !== TARIFF_CURRENCY) return {};
  const out: RawSettings = { tariffCurrency: TARIFF_CURRENCY };
  if (typeof o.rate === "number" && isFinite(o.rate)) out.rate = o.rate;
  if (typeof o.sellRate === "number" && isFinite(o.sellRate)) out.sellRate = o.sellRate;
  if (o.systemCost === null || (typeof o.systemCost === "number" && isFinite(o.systemCost))) out.systemCost = o.systemCost;
  if (typeof o.co2Factor === "number" && isFinite(o.co2Factor)) out.co2Factor = o.co2Factor;
  return out;
}

// Send the merged settings because the API replaces the stored object.
export function useSettings(enabled = true) {
  const [over, setOver] = useState<RawSettings>({});
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    getSettings().then((s) => {
      if (!active) return;
      setOver(settingsInHryvnia(s));
    }).catch(() => {});
    return () => { active = false; };
  }, [enabled]);
  const save = async (patch: RawSettings) => {
    if (!enabled) return;
    const next = settingsInHryvnia({ ...over, ...patch });
    setOver(next);
    try {
      const r = await apiSave(next);
      if (r?.settings) {
        setOver(settingsInHryvnia(r.settings));
      }
    } catch {}
  };
  const raw = enabled ? over : {};
  return { settings: { ...DEFAULT_SETTINGS, ...raw }, raw, save };
}
