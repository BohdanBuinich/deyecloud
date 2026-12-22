import { describe, expect, it } from "vitest";
import { verifyStation, waitForBuild } from "./deploy.ts";

const ORIGIN = new URL("https://station.example/");
/** Answers ping with these builds in turn, then the last one for ever. */
const answering = (builds: string[]) => {
  let i = 0;
  return async () => new Response(null, { headers: { "X-App-Build": builds[Math.min(i++, builds.length - 1)] } });
};

describe("waitForBuild", () => {
  it("waits while the previous build still answers", async () => {
    const fetch = answering(["old", "old", "new"]);
    await expect(waitForBuild(ORIGIN, "new", { fetch, everyMs: 1 })).resolves.toBeUndefined();
  });

  it("gives up naming the build that still answers", async () => {
    await expect(waitForBuild(ORIGIN, "new", { fetch: answering(["old"]), everyMs: 1, timeoutMs: 20 }))
      .rejects.toThrow("Production still answers with build old, not new.");
  });
});

describe("verifyStation", () => {
  const sync = (build: string) => Response.json({ t: "sync", build, serverTime: 1, status: {} });
  const signedIn = () => new Response(null, { headers: { "Set-Cookie": "deye_auth=x" } });

  it("accepts a sync of this build and a working sign-in", async () => {
    let calls = 0;
    const fetch = async () => (calls++ ? signedIn() : sync("b2"));
    await expect(verifyStation(ORIGIN, "b2", "123456", fetch)).resolves.toBeUndefined();
  });

  it("refuses a sync of another build", async () => {
    await expect(verifyStation(ORIGIN, "b2", "123456", async () => sync("b1"))).rejects.toThrow(/Dashboard verification failed/);
  });

  it("refuses a build the operator cannot sign in to", async () => {
    let calls = 0;
    const fetch = async () => (calls++ ? new Response(null, { status: 401 }) : sync("b2"));
    await expect(verifyStation(ORIGIN, "b2", "123456", fetch)).rejects.toThrow("Operator sign-in failed (HTTP 401).");
  });
});
