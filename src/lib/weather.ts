import { weatherCopy } from "../locales/weather";
import { SITE_TIME_ZONE } from "./format";
import { formatCalendarDate } from "./locale";
import { siteParts, type SiteTimeZone } from "./siteTime";
// App weather condition codes map to a localized label and icon.
export const COND: Record<number, [string, string]> = {
  1: [weatherCopy.clear, "sun"], 2: [weatherCopy.partlyCloudy, "partly"], 3: [weatherCopy.mostlyCloudy, "cloud"], 4: [weatherCopy.overcast, "cloud"],
  5: [weatherCopy.lightRain, "rain"], 6: [weatherCopy.moderateRain, "rain"], 7: [weatherCopy.heavyRain, "rain"], 8: [weatherCopy.thunderstorm, "storm"],
  9: [weatherCopy.severeCold, "cloud"], 10: [weatherCopy.cold, "cloud"], 11: [weatherCopy.cool, "cloud"], 12: [weatherCopy.hot, "sun"],
};
export const isNightAt = (t: string | number) => {
  const ts = new Date(t).getTime() / 1000;
  if (!Number.isFinite(ts)) return false;
  const { hour } = siteParts(ts, SITE_TIME_ZONE);
  return hour < 6 || hour >= 18;
};
export const isNightNow = () => isNightAt(Date.now());

export const condText = (c: number, night = false) => {
  if (night && (c === 1 || c === 12)) return weatherCopy.clearNight;
  return (COND[c] || [weatherCopy.unknown, "cloud"])[0];
};
export const DAYLBL = [weatherCopy.today, weatherCopy.tomorrow, weatherCopy.dayAfterTomorrow];
export const shortDate = (t: string) => formatCalendarDate(t.slice(0, 10), { weekday: "short" });

// Solar potential from shortwave radiation (W/m²) or fall back to condition
export function solarInfo(cond: number, sw?: number | null): { pct: number; label: string } {
  let p = sw == null ? null : Math.max(0, Math.min(100, Math.round(((sw - 350) / 300) * 100)));
  if (p == null) p = [1, 2, 12].includes(cond) ? 85 : cond === 3 ? 55 : [4, 9, 10, 11].includes(cond) ? 40 : 20;
  return { pct: p, label: p >= 70 ? weatherCopy.excellent : p >= 45 ? weatherCopy.good : p >= 25 ? weatherCopy.moderate : weatherCopy.poor };
}

// "Feels like" (heat index, NOAA Rothfusz) — only meaningful when it's warm and humid;
// otherwise the air temperature is what you feel.
export function feelsLike(t: number, rh: number): number {
  if (!(t >= 27 && rh >= 40)) return t;
  const f = t * 9 / 5 + 32;
  const hi = -42.379 + 2.04901523 * f + 10.14333127 * rh - 0.22475541 * f * rh - 6.83783e-3 * f * f
    - 5.481717e-2 * rh * rh + 1.22874e-3 * f * f * rh + 8.5282e-4 * f * rh * rh - 1.99e-6 * f * f * rh * rh;
  return (hi - 32) * 5 / 9;
}

// Sky phase from the location's real sunrise/sunset ("HH:MM", local) — falls back to the clock.
export type SkyPhase = "night" | "dawn" | "day" | "golden" | "dusk";
export const siteMinutes = (now: Date, zone: SiteTimeZone = SITE_TIME_ZONE) => {
  const { hour, minute } = siteParts(now.getTime() / 1000, zone);
  return hour * 60 + minute;
};
// strict "HH:MM" → minutes; anything else (e.g. the "—" placeholder) → null, never 00:00
export const hm = (s?: string | null): number | null => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(s ?? "").trim());
  if (!m) return null;
  const h = +m[1], mi = +m[2];
  return h < 24 && mi < 60 ? h * 60 + mi : null;
};
export function skyPhase(now: Date, rise?: string, set?: string, zone: SiteTimeZone = SITE_TIME_ZONE): SkyPhase {
  const t = siteMinutes(now, zone);
  let r = hm(rise), s = hm(set);
  if (r == null || s == null || s <= r) { r = 6 * 60; s = 18 * 60; } // unknown/invalid → plain clock fallback
  if (t < r - 35 || t >= s + 30) return "night";
  if (t < r + 40) return "dawn";
  if (t >= s) return "dusk";
  if (t >= s - 75) return "golden";
  return "day";
}
// Sun position on today's arc: x 0..1 across the sky, elevation in degrees (0 when down).
export function sunPos(now: Date, sun?: { rise?: string; set?: string; arc?: number[] }, zone: SiteTimeZone = SITE_TIME_ZONE): { x: number; elev: number } | null {
  const r = hm(sun?.rise), s = hm(sun?.set), t = siteMinutes(now, zone);
  if (r == null || s == null || s <= r || t < r || t > s) return null;
  const x = (t - r) / (s - r);
  const arc = sun?.arc || [];
  if (arc.length < 2) return { x, elev: Math.sin(Math.PI * x) * 60 };
  const i = x * (arc.length - 1), lo = Math.floor(i), hi = Math.min(arc.length - 1, lo + 1);
  return { x, elev: arc[lo] + (arc[hi] - arc[lo]) * (i - lo) };
}
export type SkyWx = "clear" | "partly" | "cloud" | "rain" | "storm";
export const skyWx = (c: number): SkyWx =>
  c === 8 ? "storm" : c >= 5 && c <= 7 ? "rain" : c === 2 ? "partly" : c === 1 || c === 12 ? "clear" : "cloud";
