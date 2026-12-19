#!/usr/bin/env node
/**
 * One-command production setup for Cloudflare Workers.
 *
 *   1) npm install
 *   2) npx wrangler login           (browser login, once)
 *   3) fill secrets in .dev.vars     (Deye account, building station ID, operator PIN, session secret)
 *   4) npm run setup                 ← this script: D1 + secrets + deploy, automatically
 *
 * Idempotent — safe to re-run. Tables auto-create on first request (ensureSchema),
 * so no manual schema step is needed.
 */
import { readFileSync, writeFileSync, existsSync, rmSync } from "node:fs";
import { execSync } from "node:child_process";

const cfg = readFileSync("wrangler.jsonc", "utf8");
const dbNameField = /^([ \t]*)"database_name":\s*"([A-Za-z0-9_-]+)"[ \t]*(,?)[ \t]*$/m;
const DB_NAME = cfg.match(dbNameField)?.[2];
if (!DB_NAME) throw new Error("Missing database_name in wrangler.jsonc");
const W = "npx wrangler";
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const PLACEHOLDER = "00000000-0000-0000-0000-000000000000";

const cap = (cmd) => execSync(cmd, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const show = (cmd) => execSync(cmd, { stdio: "inherit" });
const log = (m) => console.log("\x1b[36m▸\x1b[0m " + m);
const ok = (m) => console.log("\x1b[32m✓\x1b[0m " + m);
const die = (m) => { console.error("\x1b[31m✗ " + m + "\x1b[0m"); process.exit(1); };

if (!existsSync(".dev.vars")) die("Скопіюйте .dev.vars.example до .dev.vars і задайте параметри будинку");
const secrets = {};
for (const line of readFileSync(".dev.vars", "utf8").split(/\r?\n/)) {
  const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/);
  if (!match) continue;
  const value = match[2].trim().replace(/^(["'])(.*)\1$/, "$2");
  if (value) secrets[match[1]] = value;
}
const credentials = ["DEYE_APP_ID", "DEYE_EMAIL", "DEYE_APP_SECRET", "DEYE_PASSWORD"];
const missing = credentials.filter((key) => !secrets[key] || secrets[key].startsWith("your_"));
if (missing.length) die(`Задайте значення у .dev.vars (${missing.join(", ")})`);
if (/"BUILDING_MODE":\s*"1"/.test(cfg)) {
  if (!/^\d{6,8}$/.test(secrets.APP_PIN ?? "")) die("Задайте PIN оператора (APP_PIN) з 6–8 цифр");
  if ((secrets.SESSION_SECRET?.length ?? 0) < 32) die("Задайте SESSION_SECRET довжиною щонайменше 32 символи");
  if (!/^[1-9]\d*$/.test(secrets.DEYE_STATION_ID ?? "") || !Number.isSafeInteger(Number(secrets.DEYE_STATION_ID))) {
    die("Задайте DEYE_STATION_ID для станції будинку");
  }
}

// 1) Cloudflare auth ---------------------------------------------------------
try { cap(`${W} whoami`); }
catch { die("Виконайте npx wrangler login і повторіть npm run setup"); }
ok("Обліковий запис Cloudflare підключено");

// 2) D1 database — find or create, then write the real id into wrangler.jsonc -
let dbId;
let out;
try { out = cap(`${W} d1 info ${DB_NAME}`); } catch { out = ""; }
let m = out.match(UUID);
if (m && m[0] !== PLACEHOLDER) {
  dbId = m[0];
  ok(`Знайдено базу D1 ${DB_NAME}`);
} else {
  log(`Створюємо базу D1 ${DB_NAME}`);
  try { out = cap(`${W} d1 create ${DB_NAME}`); } catch (e) { out = (e.stdout || "") + (e.stderr || ""); }
  m = out.match(UUID);
  if (!m || m[0] === PLACEHOLDER) { try { m = cap(`${W} d1 info ${DB_NAME}`).match(UUID); } catch {} }
  if (!m || m[0] === PLACEHOLDER) die(`Не вдалося отримати ідентифікатор D1 для ${DB_NAME}`);
  dbId = m[0];
  ok(`Базу D1 створено (${dbId.slice(0, 8)}…)`);
}
if (cfg.includes(PLACEHOLDER)) {
  writeFileSync("wrangler.jsonc", cfg.replace(PLACEHOLDER, dbId));
  ok("Ідентифікатор D1 записано у wrangler.jsonc");
} else if (!/^\s*"database_id":/m.test(cfg)) {
  writeFileSync("wrangler.jsonc", cfg.replace(dbNameField, (_, indent, name, comma) =>
    `${indent}"database_name": "${name}",\n${indent}"database_id": "${dbId}"${comma}`));
  ok("Окрему базу D1 під’єднано у wrangler.jsonc");
} else {
  const bound = cfg.match(/^\s*"database_id":\s*"([^"]+)"/m)?.[1];
  if (bound !== dbId) die("Ідентифікатор D1 у wrangler.jsonc відрізняється від бази, знайденої за назвою");
  log("Базу D1 уже під’єднано");
}

// 3) Secrets — upload the non-empty values without printing them.
const tmp = ".secrets.tmp.json";
writeFileSync(tmp, JSON.stringify(secrets), { mode: 0o600, flag: "wx" });
try {
  log(`Завантажуємо секрети (${Object.keys(secrets).join(", ")})`);
  show(`${W} secret bulk ${tmp}`);
  ok("Секрети збережено");
} finally {
  rmSync(tmp, { force: true });
}

// 4) Build + deploy ----------------------------------------------------------
log("Збираємо й розгортаємо застосунок");
show("npm run deploy");
console.log("\n\x1b[32m✓ Worker розгорнуто. Відкрийте адресу, яку показав Wrangler.\x1b[0m");
