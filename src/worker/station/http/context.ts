/* What the routes work with: the station's parts, and the few steps they share. */
import { createMiddleware } from "hono/factory";
import type { PollResult } from "../../../shared/contract";
import { dayAt } from "../../../shared/siteTime";
import type { Deye } from "../../deye/client";
import type { TelegramCall } from "../../telegram/api";
import { operatorSecrets, type StationEnv } from "../config";
import type { LiveHub } from "../live/hub";
import type { StationView } from "../live/view";
import type { Sql } from "../storage/sql";
import { hasSession } from "./session";

export interface ApiDeps {
  sql: Sql;
  env: StationEnv;
  zone: string;
  now: () => number;
  deye: Deye;
  view: StationView;
  hub: LiveHub;
  telegram: TelegramCall | null;
  collectNow: () => Promise<PollResult>;
}

export type ApiEnv = { Variables: { operator?: true } };

export function apiContext(deps: ApiDeps) {
  const { sql, env, zone, view, hub, now } = deps;
  return {
    ...deps,
    today: () => dayAt(now(), zone),
    /** Stored data changed: rebuild the status and send every open page the whole of today. */
    changed: () => {
      const at = now();
      view.refresh(at);
      hub.broadcast(view.sync(at, null));
    },
    /** Lets only a signed-in operator through. */
    operator: createMiddleware<ApiEnv>(async (c, next) => {
      const secrets = operatorSecrets(env);
      if (!secrets || !await hasSession(c, sql, secrets, now())) return c.json({ error: "unauthorized" }, 401);
      c.set("operator", true);
      await next();
    }),
  };
}

export type ApiContext = ReturnType<typeof apiContext>;
