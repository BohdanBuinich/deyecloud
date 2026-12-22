import type { IconName } from "./Icon";

/** Below this charge (%) a battery is drawn as low. Only a look: the operator's own
 *  threshold decides when the building is warned. */
const LOOKS_LOW = 25;

export const looksLow = (soc: number | null): boolean => soc != null && soc < LOOKS_LOW;
export const batteryIcon = (soc: number | null): IconName => (looksLow(soc) ? "batteryLow" : "battery");
