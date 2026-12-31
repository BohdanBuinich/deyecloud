/* npm run deploy: checks the production configuration in .env.vars, builds and uploads the
   Worker with its secrets under a new build id, waits until production serves that
   build and its page, then verifies the dashboard, the operator sign-in and the Telegram webhook.

   npm run deploy:check builds and checks without uploading. */
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";
import { WORKER_NAME } from "../cloudflare.config.ts";
import { API, BUILD_HEADER, WEBHOOK_SECRET_HEADER } from "../src/shared/api.ts";
import { MINUTE_MS } from "../src/shared/durations.ts";
import { buildId } from "../tools/buildId.ts";
import { main, readProduction, type Production, type Telegram } from "./production.ts";
import { ANSWER_WITHIN_MS, signIn } from "./station.ts";
import { registerWebhook } from "./telegram.ts";

interface WaitOptions {
  fetch?: typeof fetch;
  timeoutMs?: number;
  everyMs?: number;
}

/** Why a visitor would not get this build yet, or null when they would: the Worker, the page and its files reach Cloudflare's locations separately. */
async function missingFrom(origin: URL, build: string, send: typeof fetch): Promise<string | null> {
  const get = (path: string) => send(new URL(path, origin), { signal: AbortSignal.timeout(ANSWER_WITHIN_MS) });
  const answering = (await get(API.ping)).headers.get(BUILD_HEADER);
  if (answering !== build) return `Production still answers with build ${answering ?? "(none)"}, not ${build}.`;
  const files = [...(await (await get("/")).text()).matchAll(/(?:src|href)="(\/[^"]+\.(js|css))"/g)];
  let named = false;
  for (const [, path, kind] of files) {
    const file = await get(path);
    const type = file.headers.get("Content-Type") ?? "";
    if (!file.ok || !type.includes(kind === "js" ? "javascript" : "css"))
      return `The page's file ${path} is not served (HTTP ${file.status}, ${type || "no type"}).`;
    if (kind === "js") named ||= (await file.text()).includes(build);
  }
  return named ? null : `The page is not of build ${build}.`;
}

/** Waits until visitors get `build`; the old one answers for a while after an upload. */
export async function waitForBuild(
  origin: URL,
  build: string,
  { fetch: send = fetch, timeoutMs = 3 * MINUTE_MS, everyMs = 3000 }: WaitOptions = {},
): Promise<void> {
  const until = Date.now() + timeoutMs;
  for (;;) {
    const missing = await missingFrom(origin, build, send).catch(
      (error: unknown) => `Production does not answer: ${String(error)}`,
    );
    if (!missing) return;
    if (Date.now() >= until) throw new Error(missing);
    await sleep(everyMs);
  }
}

/** The dashboard answers a sync of this build, and the operator can sign in. */
export async function verifyStation(
  origin: URL,
  build: string,
  pin: string,
  send: typeof fetch = fetch,
): Promise<void> {
  const res = await send(new URL(API.status, origin), { signal: AbortSignal.timeout(ANSWER_WITHIN_MS) });
  const sync = res.ok ? ((await res.json()) as { t?: string; build?: string; status?: unknown }) : null;
  if (sync?.t !== "sync" || sync.build !== build || !sync.status)
    throw new Error(`Dashboard verification failed (HTTP ${res.status}).`);
  await signIn(origin, pin, send);
}

async function verifyWebhook({ webhook, webhookSecret }: Telegram): Promise<void> {
  const res = await fetch(webhook, {
    method: "POST",
    headers: { "Content-Type": "application/json", [WEBHOOK_SECRET_HEADER]: webhookSecret },
    body: JSON.stringify({ update_id: 0 }),
    redirect: "error",
    signal: AbortSignal.timeout(ANSWER_WITHIN_MS),
  });
  if (!res.ok) throw new Error(`Telegram webhook verification failed (HTTP ${res.status}).`);
}

function publish(build: string, options: string[]): void {
  const { status, error } = spawnSync("npm", ["exec", "--", "cf", "deploy", "--no-provision", ...options], {
    env: { ...process.env, APP_BUILD: build },
    stdio: "inherit",
  });
  if (error) throw error;
  if (status !== 0) throw new Error(`cf deploy failed${status == null ? "" : ` with exit code ${status}`}.`);
}

function upload(build: string, secrets: Record<string, string>): void {
  const directory = mkdtempSync(join(tmpdir(), "deye-release-"));
  try {
    // JSON keeps literal dollars and quotes. The file is outside the build and its assets.
    const file = join(directory, "secrets.json");
    writeFileSync(file, JSON.stringify(secrets), { mode: 0o600, flag: "wx" });
    publish(build, ["--secrets-file", file]);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

async function verify(build: string, { origin, pin, telegram }: Production): Promise<void> {
  console.log(`Waiting for production to serve build ${build}…`);
  await waitForBuild(origin, build);
  await verifyStation(origin, build, pin);
  console.log(`Build ${build} answers at ${origin.origin}; dashboard and operator sign-in verified.`);
  if (!telegram) return;
  await verifyWebhook(telegram);
  await registerWebhook(telegram);
}

if (import.meta.main)
  await main(async () => {
    const {
      values: { "dry-run": dryRun },
    } = parseArgs({ options: { "dry-run": { type: "boolean", default: false } } });
    const production = readProduction();
    const build = buildId();
    if (dryRun) {
      publish(build, ["--dry-run"]);
      console.log(`Production configuration and Worker package ${build} verified locally.`);
      return;
    }
    upload(build, production.secrets);
    await verify(build, production).catch((error: unknown) => {
      console.error(
        `Build ${build} is uploaded but not verified. To see earlier versions: npx cf workers deployments list --worker ${WORKER_NAME}`,
      );
      throw error;
    });
  });
