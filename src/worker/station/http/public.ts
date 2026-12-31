/* What anyone may read: the building's state and history, and whether collection works. */
import { Hono } from "hono";
import * as v from "valibot";
import { API } from "../../../shared/api";
import { getBuildingStatus } from "../../../shared/buildingStatus";
import {
  DayDate,
  PERIODS,
  parseHolding,
  type MonthHistory,
  type Ping,
  type YearHistory,
} from "../../../shared/contract";
import { handleWebhook } from "../../telegram/webhook";
import { readReading } from "../collection/store";
import { readMonth, readPatch, readYear } from "../history/read";
import { recipients } from "../monitor/outbox";
import { problems, readFacts } from "../monitor/problems";
import type { ApiContext, ApiEnv } from "./context";
import { query } from "./validate";

const HistoryQuery = v.object({ range: v.picklist(PERIODS), date: DayDate });

export function publicRoutes({ sql, env, zone, now, deye, view, hub, telegram }: ApiContext) {
  return (
    new Hono<ApiEnv>()
      .get(API.live, (c) => hub.accept(c.req.raw))

      .get(API.status, (c) => {
        const at = now();
        return c.json(view.sync(at, view.since(at, parseHolding(new URL(c.req.url)))));
      })

      .get(API.history, query(HistoryQuery), (c) => {
        const { range, date } = c.req.valid("query");
        if (range === "day") return c.json(readPatch(sql, date, zone));
        if (range === "month") return c.json({ date, points: readMonth(sql, date) } satisfies MonthHistory);
        return c.json({ date, points: readYear(sql, date) } satisfies YearHistory);
      })

      /** For an outside uptime monitor: 200 while collection works, 503 with the problems' kinds otherwise. */
      .get(API.ping, (c) => {
        const found = problems(readFacts(sql, deye.login.status()), now());
        return c.json(
          { ok: !found.length, problems: found.map((p) => p.kind) } satisfies Ping,
          found.length ? 503 : 200,
        );
      })

      // The Worker has already checked the webhook's secret (src/worker/index.ts).
      .post(API.telegram, (c) => {
        if (!telegram) return c.json({ error: "not found" }, 404);
        return handleWebhook(
          c.req.raw,
          {
            groupId: env.TELEGRAM_BUILDING_GROUP_ID,
            statisticsUrl: env.TELEGRAM_BUILDING_STATISTICS_URL,
            recipients: recipients(env.TELEGRAM_ALERT_USER_IDS),
          },
          () => getBuildingStatus(readReading(sql), now()),
          telegram,
        );
      })
  );
}
