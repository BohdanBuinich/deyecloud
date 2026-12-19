// Real meteorological weather icons (Meteocons by Bas Milius, MIT).
// Bundled via npm + Vite -> hashed assets -> precached by the PWA (works offline).
import clearDay from "@meteocons/svg/fill/clear-day.svg";
import clearNight from "@meteocons/svg/fill/clear-night.svg";
import partlyDay from "@meteocons/svg/fill/partly-cloudy-day.svg";
import partlyNight from "@meteocons/svg/fill/partly-cloudy-night.svg";
import cloudy from "@meteocons/svg/fill/cloudy.svg";
import overcastDay from "@meteocons/svg/fill/overcast-day.svg";
import overcastNight from "@meteocons/svg/fill/overcast-night.svg";
import drizzle from "@meteocons/svg/fill/drizzle.svg";
import rain from "@meteocons/svg/fill/rain.svg";
import storm from "@meteocons/svg/fill/thunderstorms-rain.svg";

// Normalized weather condition and time of day map to a Meteocons asset.
export function wxIconSrc(cond: number, night = false): string {
  switch (cond) {
    case 1:
    case 12:
      return night ? clearNight : clearDay;
    case 2:
    case 11:
      return night ? partlyNight : partlyDay;
    case 3:
      return cloudy;
    case 4:
    case 9:
    case 10:
      return night ? overcastNight : overcastDay;
    case 5:
      return drizzle;
    case 6:
    case 7:
      return rain;
    case 8:
      return storm;
    default:
      return cloudy;
  }
}

export function WxIcon({ cond, night = false, className }: { cond: number; night?: boolean; className?: string }) {
  return <img src={wxIconSrc(cond, night)} alt="" draggable={false} className={className} />;
}
