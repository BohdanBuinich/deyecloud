/* The operator's tools for the stored data, used by hand or by a script (DEPLOY.md, Operator API). */
import { Hono } from "hono";
import * as v from "valibot";
import { API } from "../../../shared/api";
import { DayDate } from "../../../shared/contract";
import { DAY_S } from "../../../shared/durations";
import { addDays } from "../../../shared/siteTime";
import { operatorSecrets } from "../config";
import { refreshMonth } from "../history/month";
import { purge } from "../history/purge";
import { REFILL_MAX_DAYS, affectsLive, refillDays } from "../history/refill";
import { problems, readFacts } from "../monitor/problems";
import { newestSampleAt, SAMPLES_RETENTION_DAYS } from "../storage/samples";
import type { ApiContext, ApiEnv } from "./context";
import { confirm, query, whole } from "./validate";

const PURGE_MAX_S = 31 * DAY_S;

const RefillQuery = v.object({ from: DayDate, to: v.optional(DayDate) });
const MonthQuery = v.object({
  month: v.pipe(v.string(), v.regex(/^\d{4}-(0[1-9]|1[0-2])$/, "must be YYYY-MM")),
  confirm,
});
const PurgeQuery = v.pipe(
  v.object({ from: whole(), to: whole(), confirm }),
  v.check(({ from, to }) => from < to && to - from <= PURGE_MAX_S, "from must be before to, at most 31 days apart"),
);
export function maintenanceRoutes({ sql, env, zone, now, today, deye, changed, operator }: ApiContext) {
  return (
    new Hono<ApiEnv>()
      /** Always 200, for reading by hand; the ping is for monitors. */
      .get(API.health, operator, (c) => {
        const deyeLogin = deye.login.status();
        const facts = readFacts(sql, deyeLogin);
        const found = problems(facts, now());
        return c.json({
          ok: !found.length,
          problems: found,
          deyeLogin,
          operatorReady: operatorSecrets(env) != null,
          lastPollOk: facts.lastPollOk,
          lastError: facts.lastError == null ? null : { at: facts.lastErrorAt, msg: facts.lastError },
          lastSampleAt: newestSampleAt(sql),
          lastTrendAt: facts.lastTrendAt,
          jobs: sql.all("SELECT name, next_run, last_run, last_error FROM jobs ORDER BY name"),
          usage: sql.usage(),
        });
      })

      .post(API.backfill, operator, query(RefillQuery), async (c) => {
        const currentDay = today();
        const { from, to = currentDay } = c.req.valid("query");
        if (from > to || to > currentDay) return c.json({ error: "from must be <= to <= today" }, 400);
        if (from < addDays(currentDay, -SAMPLES_RETENTION_DAYS))
          return c.json({ error: `from is older than the ${SAMPLES_RETENTION_DAYS}-day sample window` }, 400);
        if (to >= addDays(from, REFILL_MAX_DAYS))
          return c.json({ error: `at most ${REFILL_MAX_DAYS} days per call` }, 400);
        const report = await refillDays(sql, deye, from, to, zone, now());
        if (affectsLive(report, today())) changed();
        return c.json(report, report.failed ? 207 : 200);
      })

      .post(API.refreshMonth, operator, query(MonthQuery), async (c) => {
        const { month, confirm: write } = c.req.valid("query");
        const currentDay = today();
        if (month > currentDay.slice(0, 7)) return c.json({ error: "month must not be in the future" }, 400);
        return c.json({ dryRun: !write, ...(await refreshMonth(sql, deye, month, currentDay, { write })) });
      })

      .post(API.purge, operator, query(PurgeQuery), (c) => {
        const { from, to, confirm: confirmed } = c.req.valid("query");
        const result = purge(sql, from, to, zone, now(), { confirm: confirmed });
        if (result.days.includes(today())) changed();
        return c.json(result);
      })
  );
}
