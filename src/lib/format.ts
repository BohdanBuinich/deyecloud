import { APP_LOCALE, localeSettings } from "../locales/config";
import { formatNumber, shellCopy } from "./locale";
import { dayAt, dayBounds, selectSiteTimeZone, siteParts } from "./siteTime";

export const SITE_TIME_ZONE = selectSiteTimeZone(import.meta.env?.VITE_SITE_TIME_ZONE);

export const powerUnits = localeSettings[APP_LOCALE].powerUnits;
export const fmtKwh = (v: number) => formatNumber(Number(v) || 0, 1);
export const fmtPower = (w: number) => {
  const a = Math.abs(Number(w) || 0);
  return a < 1000 ? `${formatNumber(a)} ${powerUnits.w}` : `${formatNumber(a / 1000, 2)} ${powerUnits.kw}`;
};

export const siteDay = (ts = Date.now() / 1000) => dayAt(ts, SITE_TIME_ZONE);
export const siteToday = () => siteDay();
export const siteDayBounds = (day: string) => dayBounds(day, SITE_TIME_ZONE);
export const siteClock = (ts: number) => siteParts(ts, SITE_TIME_ZONE).time.slice(0, 5);
export const siteHour = (ts: number) => {
  const { hour, minute } = siteParts(ts, SITE_TIME_ZONE);
  return hour + minute / 60;
};
export const siteDateTime = (ts: number) => {
  const { day, time } = siteParts(ts, SITE_TIME_ZONE);
  return `${day} ${time}`;
};
export const timeStr = (ts: number) => siteClock(ts || Date.now() / 1000);

export const greeting = () => {
  const h = siteHour(Date.now() / 1000);
  return shellCopy.header.greeting[h < 12 ? 0 : h < 17 ? 1 : 2];
};
