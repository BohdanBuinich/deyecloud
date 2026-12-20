/* Backs up the station's storage through the operator API, or restores a backup.

     npm run backup                      every table to backups/<UTC time>/<table>.ndjson
     npm run backup -- restore <folder>  sends each file back, in parts the import accepts

   Reads WORKER_URL and APP_PIN from .env.vars; `--env .dev.vars --url http://127.0.0.1:5174`
   points it at the local station. Backups hold the building's history: keep them private,
   never in this public repository (backups/ is ignored by Git). */
import { pathToFileURL } from "node:url";
import { createWriteStream, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { parseArgs, parseEnv } from "node:util";

/** The tables GET /api/_export serves (src/worker/station/history.ts, TABLES). */
const TABLES = ["samples", "daily", "device_samples", "settings", "channels"];
/** POST /api/_import takes at most 16 MB; parts stay well under it. */
const PART_BYTES = 8 * 1024 * 1024;

async function signIn(origin, pin) {
  const res = await fetch(new URL("/api/login", origin), {
    method: "POST", headers: { "Content-Type": "application/json", Origin: origin },
    body: JSON.stringify({ pin }), redirect: "error", signal: AbortSignal.timeout(15_000),
  });
  const cookie = res.headers.get("Set-Cookie")?.split(";")[0];
  if (!res.ok || !cookie) throw new Error(`Sign-in failed (HTTP ${res.status}).`);
  return cookie;
}

async function backup(origin, cookie) {
  const folder = join("backups", new Date().toISOString().replace(/[:.]/g, "-"));
  mkdirSync(folder, { recursive: true });
  for (const table of TABLES) {
    const res = await fetch(new URL(`/api/_export?table=${table}`, origin), { headers: { Cookie: cookie }, signal: AbortSignal.timeout(300_000) });
    if (!res.ok || !res.body) throw new Error(`Export of ${table} failed (HTTP ${res.status}).`);
    const file = join(folder, `${table}.ndjson`);
    await pipeline(Readable.fromWeb(res.body), createWriteStream(file));
    const rows = readFileSync(file, "utf8").split("\n").filter(Boolean).length;
    console.log(`${table}: ${rows} rows`);
  }
  console.log(`Backed up to ${folder}`);
}

/** Splits NDJSON into parts of whole lines, each under `max` bytes. */
export function parts(text, max = PART_BYTES) {
  const out = [];
  let part = "";
  for (const line of text.split("\n").filter(Boolean)) {
    if (part && Buffer.byteLength(part) + Buffer.byteLength(line) + 1 > max) { out.push(part); part = ""; }
    part += line + "\n";
  }
  if (part) out.push(part);
  return out;
}

async function restore(origin, cookie, folder) {
  const files = readdirSync(folder).filter((f) => TABLES.includes(f.replace(/\.ndjson$/, "")));
  if (!files.length) throw new Error(`${folder} holds no table files.`);
  for (const file of files) {
    const table = file.replace(/\.ndjson$/, "");
    let inserted = 0;
    for (const body of parts(readFileSync(join(folder, file), "utf8"))) {
      const res = await fetch(new URL(`/api/_import?table=${table}`, origin), {
        method: "POST", headers: { Cookie: cookie, Origin: origin, "Content-Type": "application/x-ndjson" }, body,
        signal: AbortSignal.timeout(300_000),
      });
      const answer = await res.json().catch(() => null);
      if (!res.ok || !answer?.ok) throw new Error(`Import of ${table} failed (HTTP ${res.status}): ${answer?.error ?? ""}`);
      inserted += answer.inserted;
    }
    console.log(`${table}: ${inserted} rows stored`);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const { values: options, positionals } = parseArgs({
    allowPositionals: true,
    options: { env: { type: "string", default: ".env.vars" }, url: { type: "string" } },
  });
  const vars = parseEnv(readFileSync(options.env, "utf8"));
  const origin = new URL(options.url ?? vars.WORKER_URL ?? "").origin;
  if (!vars.APP_PIN) throw new Error(`Set APP_PIN in ${options.env}.`);
  const [command = "backup", folder] = positionals;
  const cookie = await signIn(origin, vars.APP_PIN);
  if (command === "backup") await backup(origin, cookie);
  else if (command === "restore" && folder) await restore(origin, cookie, folder);
  else throw new Error("Usage: npm run backup [-- restore <folder>]");
}
