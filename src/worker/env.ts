import type { StationEnv } from "./station/config";

export interface Env extends StationEnv {
  ASSETS: Fetcher;
  /** Browser reports one address may send: 30 a minute, as residents may share one (cloudflare.config.ts). */
  CLIENT_REPORTS?: RateLimit;
}

declare global {
  // Merges with the runtime types' own namespace, and types ctx.exports.
  namespace Cloudflare {
    interface GlobalProps {
      mainModule: typeof import("./index");
      durableNamespaces: "Station";
    }
  }
}
