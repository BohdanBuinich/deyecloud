/* Request checks. A route names the shape it takes; anything else is answered 400 with what was wrong. */
import { vValidator } from "@hono/valibot-validator";
import * as v from "valibot";

export const issueText = (issues: readonly [v.BaseIssue<unknown>, ...v.BaseIssue<unknown>[]]): string =>
  issues.map((issue) => [v.getDotPath(issue), issue.message].filter(Boolean).join(": ")).join("; ");

export const query = <const S extends v.GenericSchema<any, any>>(schema: S) => vValidator("query", schema, (result, c) => {
  if (!result.success) return c.json({ error: issueText(result.issues) }, 400);
});

export const json = <const S extends v.GenericSchema<any, any>>(schema: S) => vValidator("json", schema, (result, c) => {
  if (!result.success) return c.json({ error: issueText(result.issues) }, 400);
});

/** A whole number in a query string. */
export const whole = (min = 0, max = Number.MAX_SAFE_INTEGER) =>
  v.pipe(v.string(), v.regex(/^\d+$/, "must be a whole number"), v.transform(Number), v.minValue(min), v.maxValue(max));

/** `confirm=1`: do it; anything else, or nothing: only say what it would do. */
export const confirm = v.optional(v.pipe(v.string(), v.transform((value) => value === "1")), "0");
