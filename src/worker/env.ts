import type { StationEnv } from "./station/config";

export interface Env extends StationEnv {
  ASSETS: Fetcher;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace -- merges with the runtime types' Cloudflare namespace (types ctx.exports)
  namespace Cloudflare {
    interface GlobalProps {
      mainModule: typeof import("./index");
      durableNamespaces: "Station";
    }
  }
}
