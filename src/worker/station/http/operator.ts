/* The operator's screens: the inverter, its history and alerts, the battery, the settings. */
import { Hono } from "hono";
import * as v from "valibot";
import { API } from "../../../shared/api";
import { Settings, type GridEvents } from "../../../shared/contract";
import { DAY_S } from "../../../shared/durations";
import { readDevice } from "../device/snapshot";
import { DEVICE_RETENTION_DAYS, readTrends } from "../device/trends";
import { gridEvents } from "../grid/events";
import { readLearned } from "../jobs/battery";
import { readSettings, saveSettings } from "../settings";
import type { ApiContext, ApiEnv } from "./context";
import { json, query, whole } from "./validate";

const EventsQuery = v.object({ days: whole(1, 14) });
const TrendsQuery = v.object({
  sn: v.pipe(v.string(), v.regex(/^[A-Za-z0-9_-]{1,64}$/, "must be a device serial")),
  days: whole(1, DEVICE_RETENTION_DAYS),
  keys: v.pipe(
    v.string(),
    v.nonEmpty(),
    v.transform((keys) => keys.split(",")),
    v.maxLength(12),
  ),
});

export function operatorRoutes({ sql, now, changed, operator }: ApiContext) {
  return new Hono<ApiEnv>()
    .get(API.device, operator, (c) => c.json(readDevice(sql, now())))

    .get(API.deviceHistory, operator, query(TrendsQuery), (c) => {
      const { sn, days, keys } = c.req.valid("query");
      return c.json(readTrends(sql, sn, keys, days, now()));
    })

    .get(API.events, operator, query(EventsQuery), (c) => {
      const { days } = c.req.valid("query");
      return c.json({ days, events: gridEvents(sql, now() - days * DAY_S) } satisfies GridEvents);
    })

    .get(API.batteryHealth, operator, (c) => c.json(readLearned(sql).health))

    .get(API.settings, operator, (c) => c.json(readSettings(sql)))

    .post(API.settings, operator, json(Settings), (c) => {
      const settings = c.req.valid("json");
      saveSettings(sql, settings);
      changed();
      return c.json(settings);
    });
}
