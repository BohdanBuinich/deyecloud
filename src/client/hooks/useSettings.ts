import { getSettings } from "../api/endpoints";
import { useLoad } from "./useLoad";

/** Where the screens keep the operator's settings (state/loaded.ts). */
export const SETTINGS_KEY = "settings";

/** The operator's settings; residents may not ask for them. */
export const useSettings = (allowed = true) => useLoad(SETTINGS_KEY, allowed ? getSettings : null);
