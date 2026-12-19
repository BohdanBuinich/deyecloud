/* Drops samples past 90 days and inverter history past 180, once a station day. */
import { addDays, dayAt, dayBounds, siteHourStart } from "../../../shared/siteTime";
import { DEVICE_RETENTION_DAYS, SAMPLES_RETENTION_DAYS } from "../constants";
import type { Job } from "./types";

export const pruneJob: Job<null> = {
  name: "prune",
  initial: null,
  async run({ sql, now, zone }) {
    const today = dayAt(now, zone);
    sql.run("DELETE FROM samples WHERE ts < ?", siteHourStart(addDays(today, -SAMPLES_RETENTION_DAYS), 0, zone));
    sql.run("DELETE FROM device_samples WHERE ts < ?", siteHourStart(addDays(today, -DEVICE_RETENTION_DAYS), 0, zone));
    return { state: null, next: dayBounds(today, zone)[1] + 600 };
  },
};
