/* Drops samples past 90 days, inverter history past 180 and old alert deliveries, once a station day. */
import { MINUTE_S } from "../../../shared/durations";
import { addDays, dayAt, dayBounds, siteHourStart } from "../../../shared/siteTime";
import { DEVICE_RETENTION_DAYS } from "../device/trends";
import { pruneAlerts } from "../monitor/outbox";
import { SAMPLES_RETENTION_DAYS } from "../storage/samples";
import type { Job } from "./types";

/** How long after midnight it runs. */
const AFTER_MIDNIGHT_S = 10 * MINUTE_S;

export const pruneJob: Job<null> = {
  name: "prune",
  initial: null,
  async run({ sql, now, zone }) {
    const today = dayAt(now, zone);
    sql.run("DELETE FROM samples WHERE ts < ?", siteHourStart(addDays(today, -SAMPLES_RETENTION_DAYS), 0, zone));
    sql.run("DELETE FROM device_samples WHERE ts < ?", siteHourStart(addDays(today, -DEVICE_RETENTION_DAYS), 0, zone));
    pruneAlerts(sql, now);
    return { state: null, next: dayBounds(today, zone)[1] + AFTER_MIDNIGHT_S };
  },
};
