/* The operator's tools for the stored data, used by hand or by a script (DEPLOY.md, Operator API). */
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import * as v from "valibot";
import { DayDate } from "../../../shared/contract";
import { DAY_S } from "../../../shared/durations";
import { addDays } from "../../../shared/siteTime";
import { operatorSecrets } from "../config";
import { refreshMonth } from "../history/month";
import { purge } from "../history/purge";
import { REFILL_MAX_DAYS, refillDays } from "../history/refill";
import { TABLES } from "../history/tables";
import { exportRows, importRows } from "../history/transfer";
import { problems, readFacts } from "../monitor/problems";
import { newestSampleAt, SAMPLES_RETENTION_DAYS } from "../storage/samples";
import type { ApiContext, ApiEnv } from "./context";
import { confirm, issueText, query, whole } from "./validate";

const PURGE_MAX_S = 31 * DAY_S;
const IMPORT_MAX_BYTES = 16 * 1024 * 1024;
const EXPORT_CHUNK_ROWS = 500;

const RefillQuery = v.object({ from: DayDate, to: v.optional(DayDate) });
const MonthQuery = v.object({ month: v.pipe(v.string(), v.regex(/^\d{4}-(0[1-9]|1[0-2])$/, "must be YYYY-MM")), confirm });
const PurgeQuery = v.pipe(
  v.object({ from: whole(), to: whole(), confirm }),
  v.check(({ from, to }) => from < to && to - from <= PURGE_MAX_S, "from must be before to, at most 31 days apart"),
);
const TableQuery = v.object({ table: v.picklist(TABLES) });

/** Rows as NDJSON, read from storage only as fast as the client takes them. */
function ndjson(rows: Iterable<unknown>): ReadableStream<Uint8Array> {
  const source = rows[Symbol.iterator](), encoder = new TextEncoder();
  return new ReadableStream({
    pull(controller) {
      let text = "";
      for (let i = 0; i < EXPORT_CHUNK_ROWS; i++) {
        const { done, value } = source.next();
        if (done) {
          if (text) controller.enqueue(encoder.encode(text));
          controller.close();
          return;
        }
        text += `${JSON.stringify(value)}\n`;
      }
      controller.enqueue(encoder.encode(text));
    },
  });
}

const parseNdjson = (text: string): unknown[] => text.split("\n").filter((line) => line.trim()).map((line) => JSON.parse(line) as unknown);

export function maintenanceRoutes({ sql, env, zone, now, today, deye, changed, operator }: ApiContext) {
  return new Hono<ApiEnv>()
    /** Always 200, for reading by hand; /api/ping is for monitors. */
    .get("/api/_health", operator, (c) => {
      const { last_poll_ok, last_error, last_error_at, last_trend_at } = sql.one<{ last_poll_ok: number | null; last_error: string | null; last_error_at: number | null; last_trend_at: number | null }>(
        "SELECT last_poll_ok, last_error, last_error_at, last_trend_at FROM health")!;
      const deyeLogin = deye.login.status();
      const found = problems(readFacts(sql, deyeLogin), now());
      return c.json({
        ok: !found.length, problems: found, deyeLogin, operatorReady: operatorSecrets(env) != null,
        lastPollOk: last_poll_ok, lastError: last_error == null ? null : { at: last_error_at, msg: last_error },
        lastSampleAt: newestSampleAt(sql), lastTrendAt: last_trend_at,
        jobs: sql.all("SELECT name, next_run, last_run, last_error FROM jobs ORDER BY name"),
        usage: sql.usage(),
      });
    })

    .post("/api/_backfill", operator, query(RefillQuery), async (c) => {
      const { from, to = today() } = c.req.valid("query");
      if (from > to || to > today()) return c.json({ error: "from must be <= to <= today" }, 400);
      if (from < addDays(today(), -SAMPLES_RETENTION_DAYS)) return c.json({ error: `from is older than the ${SAMPLES_RETENTION_DAYS}-day sample window` }, 400);
      if (to >= addDays(from, REFILL_MAX_DAYS)) return c.json({ error: `at most ${REFILL_MAX_DAYS} days per call` }, 400);
      const report = await refillDays(sql, deye, from, to, zone, now());
      if (report.days.includes(today())) changed();
      return c.json(report, report.failed ? 207 : 200);
    })

    .post("/api/_refresh_month", operator, query(MonthQuery), async (c) => {
      const { month, confirm: write } = c.req.valid("query");
      if (month > today().slice(0, 7)) return c.json({ error: "month must not be in the future" }, 400);
      return c.json({ dryRun: !write, ...await refreshMonth(sql, deye, month, today(), { write }) });
    })

    .post("/api/_purge", operator, query(PurgeQuery), (c) => {
      const { from, to, confirm: confirmed } = c.req.valid("query");
      const result = purge(sql, from, to, zone, now(), { confirm: confirmed });
      if (result.days.includes(today())) changed();
      return c.json(result);
    })

    .get("/api/_export", operator, query(TableQuery), (c) =>
      c.body(ndjson(exportRows(sql, c.req.valid("query").table)), 200, { "Content-Type": "application/x-ndjson" }))

    // A table's export can be larger than one import takes: it is sent in parts.
    .post("/api/_import", operator, bodyLimit({ maxSize: IMPORT_MAX_BYTES, onError: (c) => c.json({ error: "send at most 16 MB at a time" }, 413) }),
      query(TableQuery), async (c) => {
        try {
          const inserted = importRows(sql, c.req.valid("query").table, parseNdjson(await c.req.text()), zone, now());
          if (inserted) changed();
          return c.json({ inserted });
        } catch (error) {
          if (error instanceof SyntaxError) return c.json({ error: "body must be NDJSON" }, 400);
          if (error instanceof v.ValiError) return c.json({ error: issueText(error.issues) }, 400);
          throw error;
        }
      });
}
