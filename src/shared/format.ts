import { selectSiteTimeZone } from "./siteTime";

/** The station calendar (Europe/Kyiv unless the build says otherwise). */
export const SITE_TIME_ZONE = selectSiteTimeZone(import.meta.env?.VITE_SITE_TIME_ZONE);
