import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseEnv } from "node:util";
import { optionalSecrets, requiredSecrets } from "../cloudflare.config.ts";

const webhookPath = "/api/telegram/building";
const envFile = ".env.vars";

function httpsUrl(value, name) {
  if (!value || !URL.canParse(value)) throw new Error(`Set ${name} to an HTTPS URL.`);
  const url = new URL(value);
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) {
    throw new Error(`Set ${name} to an HTTPS URL without credentials, query parameters, or a fragment.`);
  }
  return url;
}

function productionConfig() {
  let values;
  try {
    values = parseEnv(readFileSync(envFile, "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    throw new Error(`Create ${envFile} from .dev.vars.example and configure it for production.`, { cause: error });
  }

  const missing = requiredSecrets.filter((key) => !values[key] || values[key].startsWith("your_"));
  if (missing.length) throw new Error(`Set these production values in ${envFile}: ${missing.join(", ")}.`);
  if (!/^\d{6,8}$/.test(values.APP_PIN)) throw new Error(`Set APP_PIN in ${envFile} to 6–8 digits.`);
  if (values.SESSION_SECRET.length < 32) throw new Error(`Set SESSION_SECRET in ${envFile} to at least 32 characters.`);
  if (!/^[1-9]\d*$/.test(values.DEYE_STATION_ID) || !Number.isSafeInteger(Number(values.DEYE_STATION_ID))) {
    throw new Error(`Set DEYE_STATION_ID in ${envFile} to a positive integer.`);
  }

  const workerUrl = httpsUrl(values.WORKER_URL, "WORKER_URL");
  if (workerUrl.pathname !== "/") throw new Error("Set WORKER_URL to the dashboard origin.");
  const hasTelegram = Boolean(values.TELEGRAM_BUILDING_BOT_TOKEN || values.TELEGRAM_BUILDING_WEBHOOK_SECRET
    || values.TELEGRAM_ALERT_USER_IDS);
  let webhookUrl;
  if (hasTelegram) {
    if (!/^\d+:[A-Za-z0-9_-]+$/.test(values.TELEGRAM_BUILDING_BOT_TOKEN ?? "")) {
      throw new Error(`Set a valid TELEGRAM_BUILDING_BOT_TOKEN in ${envFile}.`);
    }
    if (!/^[A-Za-z0-9_-]{1,256}$/.test(values.TELEGRAM_BUILDING_WEBHOOK_SECRET ?? "")) {
      throw new Error(`Set a valid TELEGRAM_BUILDING_WEBHOOK_SECRET in ${envFile}.`);
    }
    webhookUrl = new URL(webhookPath, workerUrl);
  }

  const secrets = Object.fromEntries([...requiredSecrets, ...optionalSecrets]
    .filter((key) => values[key]).map((key) => [key, values[key]]));
  return { secrets, workerUrl, webhookUrl };
}

function run(command, args, env = process.env) {
  const { status, error } = spawnSync(command, args, { env, stdio: "inherit" });
  if (error) throw error;
  if (status !== 0) throw new Error(`${command} ${args[0]} failed${status == null ? "" : ` with exit code ${status}`}.`);
}

async function verifyWorker(workerUrl, pin) {
  const status = await fetch(new URL("/api/status", workerUrl), { signal: AbortSignal.timeout(10000) });
  const body = status.ok ? await status.json() : null;
  if (!body || typeof body !== "object" || !("status" in body) || !("day" in body)) {
    throw new Error(`Dashboard verification failed (HTTP ${status.status}).`);
  }

  const login = await fetch(new URL("/api/login", workerUrl), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ pin }),
    redirect: "error",
    signal: AbortSignal.timeout(10000),
  });
  if (!login.ok || !login.headers.has("Set-Cookie")) {
    throw new Error(`Operator login verification failed (HTTP ${login.status}).`);
  }
  console.log(`Dashboard and operator login verified at ${workerUrl.origin}.`);
}

async function verifyWebhook(webhookUrl, secret) {
  const response = await fetch(webhookUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Telegram-Bot-Api-Secret-Token": secret },
    body: JSON.stringify({ update_id: 0 }),
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(`Telegram webhook verification failed (HTTP ${response.status}).`);
}

async function deploy() {
  const args = process.argv.slice(2);
  const dryRun = args.length === 1 && args[0] === "--dry-run";
  if (args.length && !dryRun) throw new Error("Usage: node scripts/deploy.mjs [--dry-run]");
  const { secrets, workerUrl, webhookUrl } = productionConfig();

  const publish = ["exec", "--", "cf", "deploy", "--no-provision"];
  if (dryRun) {
    run("npm", [...publish, "--dry-run"]);
    console.log("Production configuration and Worker package verified locally.");
    return;
  }

  const directory = mkdtempSync(join(tmpdir(), "deye-release-"));
  const secretFile = join(directory, "secrets.json");
  try {
    // JSON preserves literal dollars and quotes. The file is outside the build and assets.
    writeFileSync(secretFile, JSON.stringify(secrets), { mode: 0o600, flag: "wx" });
    run("npm", [...publish, "--secrets-file", secretFile]);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }

  await verifyWorker(workerUrl, secrets.APP_PIN);
  if (webhookUrl) {
    await verifyWebhook(webhookUrl, secrets.TELEGRAM_BUILDING_WEBHOOK_SECRET);
    run(process.execPath, ["scripts/setup-building-telegram.mjs", "webhook"], {
      ...process.env,
      TELEGRAM_BUILDING_BOT_TOKEN: secrets.TELEGRAM_BUILDING_BOT_TOKEN,
      TELEGRAM_BUILDING_WEBHOOK_SECRET: secrets.TELEGRAM_BUILDING_WEBHOOK_SECRET,
      TELEGRAM_BUILDING_WEBHOOK_URL: webhookUrl.href,
    });
  }
}

deploy().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
