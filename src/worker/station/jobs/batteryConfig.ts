/* Once a day: the inverter's battery settings from Deye (the shutdown level the forecast
   counts down to). Deye refuses this call for accounts without control permission; the
   refusal is kept as the job's state, so the operator's health answer can say why the
   cutoff comes from elsewhere, and the call is not retried before the next day. */
import { batteryConfig } from "../../deye/inverter";
import { errorText } from "../../errorText";
import { storeBatteryConfig } from "../device/batteryConfig";
import type { Job } from "./types";

interface BatteryConfigState { error: string }

export const batteryConfigJob: Job<BatteryConfigState | null> = {
  name: "batteryConfig",
  initial: null,
  async run({ sql, deye, now, sn }) {
    if (!sn) return { state: null, next: now + 3600 };
    try {
      storeBatteryConfig(sql, sn, await batteryConfig(deye, sn), now);
      return { state: null, next: now + 86_400 };
    } catch (error) {
      const message = errorText(error);
      console.warn("Battery settings unavailable", message);
      return { state: { error: message }, next: now + 86_400 };
    }
  },
};
