import { describe, expect, it } from "vitest";
import { verifyStation, waitForBuild } from "./deploy.ts";

const ORIGIN = new URL("https://station.example/");
const SCRIPT = "/static/index-1.js";
const script = (build: string) =>
  new Response(`const build = "${build}"`, { headers: { "Content-Type": "text/javascript" } });
const html = () =>
  new Response(`<script type="module" src="${SCRIPT}"></script>`, { headers: { "Content-Type": "text/html" } });

/** Production where each address gives its answers in turn, then the last one for ever. */
function production(pings: string[], scripts: (() => Response)[]): typeof fetch {
  const next = <T>(answers: T[]) => (answers.length > 1 ? answers.shift()! : answers[0]);
  return async (input) => {
    const { pathname } = input as URL;
    if (pathname === "/api/ping") return new Response(null, { headers: { "X-App-Build": next(pings) } });
    return pathname === SCRIPT ? next(scripts)() : html();
  };
}

describe("waitForBuild", () => {
  it("waits for the Worker, then for the page's files", async () => {
    const scripts = [html, () => new Response(null, { status: 404 }), () => script("old"), () => script("new")];
    await expect(
      waitForBuild(ORIGIN, "new", { fetch: production(["old", "old", "new"], scripts), everyMs: 1 }),
    ).resolves.toBeUndefined();
    expect(scripts).toHaveLength(1);
  });

  it("gives up naming the build that still answers", async () => {
    await expect(
      waitForBuild(ORIGIN, "new", { fetch: production(["old"], [() => script("old")]), everyMs: 1, timeoutMs: 20 }),
    ).rejects.toThrow("Production still answers with build old, not new.");
  });

  it("gives up naming the file that is not served", async () => {
    await expect(
      waitForBuild(ORIGIN, "new", { fetch: production(["new"], [html]), everyMs: 1, timeoutMs: 20 }),
    ).rejects.toThrow(`The page's file ${SCRIPT} is not served (HTTP 200, text/html).`);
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
    await expect(verifyStation(ORIGIN, "b2", "123456", async () => sync("b1"))).rejects.toThrow(
      /Dashboard verification failed/,
    );
  });

  it("refuses a build the operator cannot sign in to", async () => {
    let calls = 0;
    const fetch = async () => (calls++ ? new Response(null, { status: 401 }) : sync("b2"));
    await expect(verifyStation(ORIGIN, "b2", "123456", fetch)).rejects.toThrow("Operator sign-in failed (HTTP 401).");
  });
});
