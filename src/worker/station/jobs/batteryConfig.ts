/* The inverter's battery settings (cut-off charge), read once a day. Some inverters
   refuse the call for good; the refusal waits a day like an answer does. */
import { batteryConfig } from "../../deye/api";
import type { Job } from "./types";

export const batteryConfigJob: Job<null> = {
  name: "batteryConfig",
  initial: null,
  async run({ sql, deye, now, sn }) {
    if (!sn) return { state: null, next: now + 3600 };
    try {
      const config = await batteryConfig(deye, sn);
      sql.run("INSERT INTO device (sn, config, config_at) VALUES (?, ?, ?) ON CONFLICT(sn) DO UPDATE SET config = excluded.config, config_at = excluded.config_at",
        sn, JSON.stringify(config), now);
    } catch (error) {
      console.warn("Battery settings unavailable", (error as Error).message);
    }
    return { state: null, next: now + 86_400 };
  },
};
