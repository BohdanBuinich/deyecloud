/* npm run deploy: checks the production configuration in .env.vars, builds and uploads the
   Worker with its secrets under a new build id, waits until production answers with that
   build, then verifies the dashboard, the operator sign-in and the Telegram webhook.
   If anything after the upload fails, it prints how to roll back (DEPLOY.md, Roll back).

   npm run deploy:check builds and checks without uploading. */
import { pathToFileURL } from "node:url";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseEnv } from "node:util";
import { optionalSecrets, requiredSecrets } from "../cloudflare.config.ts";

const WORKER = "deyecloud-building";
const WEBHOOK_PATH = "/api/telegram/building";
const ENV_FILE = ".env.vars";
const BUILD_HEADER = "X-App-Build";

function httpsUrl(value, name) {
  if (!value || !URL.canParse(value)) throw new Error(`Set ${name} to an HTTPS URL.`);
  const url = new URL(value);
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) {
    throw new Error(`Set ${name} to an HTTPS URL without credentials, query parameters, or a fragment.`);
  }
  return url;
}

/** Reads and checks .env.vars; the secrets to upload, the dashboard and the webhook URL. */
export function productionConfig(text) {
  const values = parseEnv(text);
  const missing = requiredSecrets.filter((key) => !values[key] || values[key].startsWith("your_"));
  if (missing.length) throw new Error(`Set these production values in ${ENV_FILE}: ${missing.join(", ")}.`);
  if (!/^\d{6,8}$/.test(values.APP_PIN)) throw new Error(`Set APP_PIN in ${ENV_FILE} to 6–8 digits.`);
  if (values.SESSION_SECRET.length < 32) throw new Error(`Set SESSION_SECRET in ${ENV_FILE} to at least 32 characters.`);
  if (!/^[1-9]\d*$/.test(values.DEYE_STATION_ID) || !Number.isSafeInteger(Number(values.DEYE_STATION_ID))) {
    throw new Error(`Set DEYE_STATION_ID in ${ENV_FILE} to a positive integer.`);
  }
  const workerUrl = httpsUrl(values.WORKER_URL, "WORKER_URL");
  if (workerUrl.pathname !== "/") throw new Error("Set WORKER_URL to the dashboard origin.");
  let webhookUrl = null;
  if (values.TELEGRAM_BUILDING_BOT_TOKEN || values.TELEGRAM_BUILDING_WEBHOOK_SECRET || values.TELEGRAM_ALERT_USER_IDS) {
    if (!/^\d+:[A-Za-z0-9_-]+$/.test(values.TELEGRAM_BUILDING_BOT_TOKEN ?? "")) throw new Error(`Set a valid TELEGRAM_BUILDING_BOT_TOKEN in ${ENV_FILE}.`);
    if (!/^[A-Za-z0-9_-]{1,256}$/.test(values.TELEGRAM_BUILDING_WEBHOOK_SECRET ?? "")) throw new Error(`Set a valid TELEGRAM_BUILDING_WEBHOOK_SECRET in ${ENV_FILE}.`);
    webhookUrl = new URL(WEBHOOK_PATH, workerUrl);
  }
  const secrets = Object.fromEntries([...requiredSecrets, ...optionalSecrets].filter((key) => values[key]).map((key) => [key, values[key]]));
  return { secrets, workerUrl, webhookUrl };
}

/** The id the app and the Worker of this release carry: UTC time and the commit. */
export function buildId(date = new Date(), commit = execFileSync("git", ["rev-parse", "--short", "HEAD"], { encoding: "utf8" }).trim()) {
  return `${date.toISOString().replace(/[-:]/g, "").slice(0, 13)}-${commit}`;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Polls the public ping until production answers with `build`; old code answers for a while after an upload. */
export async function waitForBuild(origin, build, { fetch = globalThis.fetch, timeoutMs = 180_000, everyMs = 3_000 } = {}) {
  const until = Date.now() + timeoutMs;
  let seen = null;
  for (;;) {
    try {
      const res = await fetch(new URL("/api/ping", origin), { signal: AbortSignal.timeout(10_000) });
      seen = res.headers.get(BUILD_HEADER);
      if (seen === build) return;
    } catch { /* not answering yet */ }
    if (Date.now() >= until) throw new Error(`Production still answers with build ${seen ?? "(none)"}, not ${build}.`);
    await sleep(everyMs);
  }
}

/** The dashboard answers a sync of this build, and the operator can sign in. */
export async function verifyWorker(origin, build, pin, { fetch = globalThis.fetch } = {}) {
  const res = await fetch(new URL("/api/status?v=2", origin), { signal: AbortSignal.timeout(10_000) });
  const body = res.ok ? await res.json() : null;
  if (body?.t !== "sync" || body.build !== build || !body.status) throw new Error(`Dashboard verification failed (HTTP ${res.status}).`);
  const login = await fetch(new URL("/api/login", origin), {
    method: "POST", headers: { "Content-Type": "application/json", Origin: new URL(origin).origin },
    body: JSON.stringify({ pin }), redirect: "error", signal: AbortSignal.timeout(10_000),
  });
  if (!login.ok || !login.headers.has("Set-Cookie")) throw new Error(`Operator sign-in verification failed (HTTP ${login.status}).`);
}

async function verifyWebhook(webhookUrl, secret) {
  const res = await fetch(webhookUrl, {
    method: "POST", headers: { "Content-Type": "application/json", "X-Telegram-Bot-Api-Secret-Token": secret },
    body: JSON.stringify({ update_id: 0 }), redirect: "error", signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`Telegram webhook verification failed (HTTP ${res.status}).`);
}

function run(command, args, env = process.env) {
  const { status, error } = spawnSync(command, args, { env, stdio: "inherit" });
  if (error) throw error;
  if (status !== 0) throw new Error(`${command} ${args.join(" ")} failed${status == null ? "" : ` with exit code ${status}`}.`);
}

async function deploy(dryRun) {
  const { secrets, workerUrl, webhookUrl } = productionConfig(readFileSync(ENV_FILE, "utf8"));
  const build = buildId();
  const env = { ...process.env, APP_BUILD: build };
  const publish = ["exec", "--", "cf", "deploy", "--no-provision"];
  if (dryRun) {
    run("npm", [...publish, "--dry-run"], env);
    console.log(`Production configuration and Worker package ${build} verified locally.`);
    return;
  }

  const directory = mkdtempSync(join(tmpdir(), "deye-release-"));
  try {
    // JSON keeps literal dollars and quotes. The file is outside the build and its assets.
    const secretFile = join(directory, "secrets.json");
    writeFileSync(secretFile, JSON.stringify(secrets), { mode: 0o600, flag: "wx" });
    run("npm", [...publish, "--secrets-file", secretFile], env);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }

  try {
    console.log(`Waiting for production to answer with build ${build}…`);
    await waitForBuild(workerUrl, build);
    await verifyWorker(workerUrl, build, secrets.APP_PIN);
    console.log(`Build ${build} answers at ${workerUrl.origin}; dashboard and operator sign-in verified.`);
    if (webhookUrl) {
      await verifyWebhook(webhookUrl, secrets.TELEGRAM_BUILDING_WEBHOOK_SECRET);
      run(process.execPath, ["scripts/setup-building-telegram.mjs", "webhook"], {
        ...process.env,
        TELEGRAM_BUILDING_BOT_TOKEN: secrets.TELEGRAM_BUILDING_BOT_TOKEN,
        TELEGRAM_BUILDING_WEBHOOK_SECRET: secrets.TELEGRAM_BUILDING_WEBHOOK_SECRET,
        TELEGRAM_BUILDING_WEBHOOK_URL: webhookUrl.href,
      });
    }
  } catch (error) {
    console.error(`${error.message}\nTo roll back: npx cf workers deployments list --worker ${WORKER}, then deploy the previous version (DEPLOY.md, Roll back).`);
    throw error;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const args = process.argv.slice(2);
  const dryRun = args.length === 1 && args[0] === "--dry-run";
  if (args.length && !dryRun) {
    console.error("Usage: node scripts/deploy.mjs [--dry-run]");
    process.exitCode = 1;
  } else {
    deploy(dryRun).catch((error) => {
      if (error.code === "ENOENT") console.error(`Create ${ENV_FILE} from .dev.vars.example and configure it for production.`);
      else console.error(error.message);
      process.exitCode = 1;
    });
  }
}
