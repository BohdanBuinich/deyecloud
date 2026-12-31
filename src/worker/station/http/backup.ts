import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import * as v from "valibot";
import { API } from "../../../shared/api";
import { IMPORT_MAX_BYTES, TABLES } from "../../../shared/contract/backup";
import { exportRows, importRows } from "../history/transfer";
import type { ApiContext, ApiEnv } from "./context";
import { issueText, query } from "./validate";

const EXPORT_CHUNK_ROWS = 500;
const TableQuery = v.object({ table: v.picklist(TABLES) });

/** Rows as NDJSON, read from storage only as fast as the client takes them. */
function ndjson(rows: Iterable<unknown>): ReadableStream<Uint8Array> {
  const source = rows[Symbol.iterator](),
    encoder = new TextEncoder();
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

const parseNdjson = (text: string): unknown[] =>
  text
    .split("\n")
    .filter((line) => line.trim())
    .map((line) => JSON.parse(line) as unknown);

export function backupRoutes({ sql, zone, now, changed, operator }: ApiContext) {
  return (
    new Hono<ApiEnv>()
      .get(API.export, operator, query(TableQuery), (c) =>
        c.body(ndjson(exportRows(sql, c.req.valid("query").table)), 200, { "Content-Type": "application/x-ndjson" }),
      )

      // A table's export can be larger than one import takes: it is sent in parts.
      .post(
        API.import,
        operator,
        bodyLimit({
          maxSize: IMPORT_MAX_BYTES,
          onError: (c) => c.json({ error: "send at most 16 MB at a time" }, 413),
        }),
        query(TableQuery),
        async (c) => {
          try {
            const inserted = importRows(
              sql,
              c.req.valid("query").table,
              parseNdjson(new TextDecoder().decode(await c.req.arrayBuffer())),
              zone,
              now(),
            );
            if (inserted) changed();
            return c.json({ inserted });
          } catch (error) {
            if (error instanceof SyntaxError) return c.json({ error: "body must be NDJSON" }, 400);
            if (error instanceof v.ValiError) return c.json({ error: issueText(error.issues) }, 400);
            throw error;
          }
        },
      )
  );
}
