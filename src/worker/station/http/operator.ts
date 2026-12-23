/* The operator's screens: the inverter, its history and alerts, the battery, the settings. */
import { Hono } from "hono";
import * as v from "valibot";
import { Settings, type GridEvents } from "../../../shared/contract";
import { DAY_S } from "../../../shared/durations";
import { readDevice } from "../device/snapshot";
import { DEVICE_RETENTION_DAYS, readTrends } from "../device/trends";
import { gridEvents } from "../grid/events";
import { batteryJob, readLearned } from "../jobs/battery";
import { runSoon } from "../jobs/store";
import { readSettings, saveSettings } from "../settings";
import type { ApiContext, ApiEnv } from "./context";
import { json, query, whole } from "./validate";

const EventsQuery = v.object({ days: whole(1, 14) });
const TrendsQuery = v.object({
  sn: v.pipe(v.string(), v.regex(/^[A-Za-z0-9_-]{1,64}$/, "must be a device serial")),
  days: whole(1, DEVICE_RETENTION_DAYS),
  keys: v.pipe(v.string(), v.nonEmpty(), v.transform((keys) => keys.split(",")), v.maxLength(12)),
});

export function operatorRoutes({ sql, now, changed, operator }: ApiContext) {
  return new Hono<ApiEnv>()
    .get("/api/device", operator, (c) => c.json(readDevice(sql, now())))

    .get("/api/device/history", operator, query(TrendsQuery), (c) => {
      const { sn, days, keys } = c.req.valid("query");
      return c.json(readTrends(sql, sn, keys, days, now()));
    })

    .get("/api/events", operator, query(EventsQuery), (c) => {
      const { days } = c.req.valid("query");
      return c.json({ days, events: gridEvents(sql, now() - days * DAY_S) } satisfies GridEvents);
    })

    .get("/api/battery/health", operator, (c) => c.json(readLearned(sql).health))

    .get("/api/settings", operator, (c) => c.json(readSettings(sql)))

    .post("/api/settings", operator, json(Settings), (c) => {
      const settings = c.req.valid("json");
      if (settings.capKwh !== readSettings(sql).capKwh) runSoon(sql, batteryJob.name); // its margin depends on the capacity
      saveSettings(sql, settings);
      changed();
      return c.json(settings);
    });
}
