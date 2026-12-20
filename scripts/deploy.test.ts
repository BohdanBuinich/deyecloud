import { describe, expect, it } from "vitest";
import { buildId, productionConfig, verifyWorker, waitForBuild } from "./deploy.mjs";

const ORIGIN = new URL("https://station.example/");
/** Answers ping with these builds in turn, then the last one for ever. */
const answering = (builds: string[]) => {
  let i = 0;
  return async () => new Response(null, { headers: { "X-App-Build": builds[Math.min(i++, builds.length - 1)] } });
};

describe("buildId", () => {
  it("is the UTC time to the minute and the commit, as the app and Worker carry it", () => {
    expect(buildId(new Date("2026-12-20T21:07:30Z"), "abc1234")).toBe("20261220T2107-abc1234");
  });
});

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

describe("verifyWorker", () => {
  const sync = (build: string) => Response.json({ t: "sync", build, serverTime: 1, status: {} });
  const signedIn = () => new Response(null, { headers: { "Set-Cookie": "deye_auth=x" } });

  it("accepts a sync of this build and a working sign-in", async () => {
    let calls = 0;
    const fetch = async () => (calls++ ? signedIn() : sync("b2"));
    await expect(verifyWorker(ORIGIN, "b2", "123456", { fetch })).resolves.toBeUndefined();
  });

  it("refuses a sync of another build", async () => {
    await expect(verifyWorker(ORIGIN, "b2", "123456", { fetch: async () => sync("b1") })).rejects.toThrow(/Dashboard verification failed/);
  });
});

describe("productionConfig", () => {
  const valid = ["DEYE_APP_ID=a", "DEYE_EMAIL=e", "DEYE_APP_SECRET=s", "DEYE_PASSWORD=p", "DEYE_STATION_ID=42",
    "APP_PIN=123456", `SESSION_SECRET=${"x".repeat(32)}`, "WORKER_URL=https://station.example/"].join("\n");

  it("returns the secrets and the dashboard, without a webhook when Telegram is not set", () => {
    const out = productionConfig(valid);
    expect(out.workerUrl.href).toBe("https://station.example/");
    expect(out.webhookUrl).toBeNull();
    expect(out.secrets.DEYE_STATION_ID).toBe("42");
  });

  it("names what is missing or wrong", () => {
    expect(() => productionConfig(valid.replace("APP_PIN=123456", "APP_PIN=12"))).toThrow(/APP_PIN/);
    expect(() => productionConfig(valid.replace("DEYE_APP_ID=a", "DEYE_APP_ID=your_app_id_here"))).toThrow(/DEYE_APP_ID/);
    expect(() => productionConfig(valid.replace("https://station.example/", "http://station.example/"))).toThrow(/WORKER_URL/);
  });
});
