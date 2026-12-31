/* The station's HTTP API. Residents read status and history without signing in; the rest
   needs the operator session, checked route by route: an unknown path is 404 for everyone,
   so an outdated page that calls a removed endpoint does not take the answer for a lost
   session. Every answer names the build and is not cached. */
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { BUILD_HEADER } from "../../../shared/api";
import { BUILD } from "../../../shared/build";
import { DeyeUnavailable } from "../../deye/errors";
import { authRoutes } from "./auth";
import { backupRoutes } from "./backup";
import { apiContext, type ApiDeps, type ApiEnv } from "./context";
import { maintenanceRoutes } from "./maintenance";
import { operatorRoutes } from "./operator";
import { publicRoutes } from "./public";

export function buildApp(deps: ApiDeps): Hono<ApiEnv> {
  const context = apiContext(deps);
  const app = new Hono<ApiEnv>();

  app.use(async (c, next) => {
    await next();
    c.header("Cache-Control", "no-store");
    c.header(BUILD_HEADER, BUILD);
  });

  for (const routes of [publicRoutes, authRoutes, operatorRoutes, maintenanceRoutes, backupRoutes])
    app.route("/", routes(context));

  app.notFound((c) => c.json({ error: "not found" }, 404));

  // Operators see the message (it can carry upstream detail); residents a generic error.
  app.onError((error, c) => {
    if (error instanceof HTTPException) return c.json({ error: error.message }, error.status);
    console.error("Request failed", error.message);
    if (!c.get("operator")) return c.json({ error: "internal error" }, 500);
    return c.json({ error: error.message, ...(error instanceof DeyeUnavailable && { detail: error.detail }) }, 500);
  });

  return app;
}
