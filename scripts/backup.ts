/* Backs up the station's storage through the operator API, or restores a backup.

     npm run backup                      every table to backups/<UTC time>/<table>.ndjson
     npm run backup -- restore <folder>  sends each file back, in parts the import accepts

   Reads WORKER_URL and APP_PIN from .env.vars; `--env .dev.vars --url http://127.0.0.1:5174`
   points it at the local station. Backups hold the building's history: keep them private,
   never in this public repository (backups/ is ignored by Git). */
import { createWriteStream, existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { parseArgs, parseEnv } from "node:util";
import { TABLES, type Table } from "../src/worker/station/history/tables.ts";
import { ENV_FILE, main } from "./production.ts";
import { signIn } from "./station.ts";

/** An import takes at most 16 MB; parts stay well under it. */
const PART_BYTES = 8 * 1024 * 1024;
const TIMEOUT_MS = 300_000;

const linesOf = (text: string) => text.split("\n").filter(Boolean);

/** Splits NDJSON into parts of whole lines, each under `max` bytes. */
export function parts(text: string, max = PART_BYTES): string[] {
  const out: string[] = [];
  let part: string[] = [], size = 0;
  for (const line of linesOf(text).map((l) => `${l}\n`)) {
    const bytes = Buffer.byteLength(line);
    if (part.length && size + bytes > max) {
      out.push(part.join(""));
      part = [];
      size = 0;
    }
    part.push(line);
    size += bytes;
  }
  return part.length ? [...out, part.join("")] : out;
}

/** GETs a path, or POSTs NDJSON to it. */
type Call = (path: string, body?: string) => Promise<Response>;

async function backup(call: Call): Promise<void> {
  const folder = join("backups", new Date().toISOString().replace(/[:.]/g, "-"));
  mkdirSync(folder, { recursive: true });
  for (const table of TABLES) {
    const res = await call(`/api/_export?table=${table}`);
    if (!res.ok || !res.body) throw new Error(`Export of ${table} failed (HTTP ${res.status}).`);
    const file = join(folder, `${table}.ndjson`);
    await pipeline(Readable.fromWeb(res.body), createWriteStream(file));
    console.log(`${table}: ${linesOf(readFileSync(file, "utf8")).length} rows`);
  }
  console.log(`Backed up to ${folder}`);
}

async function restoreTable(call: Call, table: Table, file: string): Promise<void> {
  let stored = 0;
  for (const body of parts(readFileSync(file, "utf8"))) {
    const res = await call(`/api/_import?table=${table}`, body);
    const answer = await res.json().catch(() => ({})) as { inserted?: number; error?: string };
    if (!res.ok) throw new Error(`Import of ${table} failed (HTTP ${res.status}): ${answer.error ?? "no answer"}`);
    stored += answer.inserted ?? 0;
  }
  console.log(`${table}: ${stored} rows stored`);
}

async function restore(call: Call, folder: string): Promise<void> {
  const files = TABLES.map((table) => ({ table, file: join(folder, `${table}.ndjson`) })).filter(({ file }) => existsSync(file));
  if (!files.length) throw new Error(`${folder} holds no table files.`);
  for (const { table, file } of files) await restoreTable(call, table, file);
}

if (import.meta.main) await main(async () => {
  const { values: { env, url }, positionals: [command = "backup", folder] } = parseArgs({
    allowPositionals: true,
    options: { env: { type: "string", default: ENV_FILE }, url: { type: "string" } },
  });
  const { WORKER_URL, APP_PIN } = parseEnv(readFileSync(env, "utf8"));
  const address = url ?? WORKER_URL;
  if (!address || !APP_PIN) throw new Error(`Set WORKER_URL and APP_PIN in ${env}.`);
  const origin = new URL(address);
  const cookie = await signIn(origin, APP_PIN);
  const call: Call = (path, body) => fetch(new URL(path, origin), {
    method: body == null ? "GET" : "POST", body, headers: { Cookie: cookie, "Content-Type": "application/x-ndjson" }, signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (command === "backup") await backup(call);
  else if (command === "restore" && folder) await restore(call, folder);
  else throw new Error("Usage: npm run backup [-- restore <folder>]");
});
