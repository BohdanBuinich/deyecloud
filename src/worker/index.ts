import type { Env } from "./env";
import { app } from "./http";
import { scheduledPoll } from "./collector";

export default {
  fetch: app.fetch,
  scheduled(_event, env, ctx) {
    ctx.waitUntil(scheduledPoll(env));
  },
} satisfies ExportedHandler<Env>;
