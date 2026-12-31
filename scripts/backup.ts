/* Backs up the station's storage through the operator API, or restores a backup.

     npm run backup                      every table to backups/<UTC time>/<table>.ndjson
     npm run backup -- restore <folder>  sends each file back, in parts the import accepts

   Reads WORKER_URL and APP_PIN from .env.vars; `--env .dev.vars --url http://127.0.0.1:5174`
   points it at the local station. Backups hold the building's history: keep them private,
   never in this public repository (backups/ is ignored by Git). */
import { createWriteStream, existsSync, mkdirSync, readFileSync } from "node:fs";
import { open, rename } from "node:fs/promises";
import { basename, join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { parseArgs, parseEnv } from "node:util";
import { API } from "../src/shared/api.ts";
import { IMPORT_MAX_BYTES, TABLES, type Table } from "../src/shared/contract/backup.ts";
import { MINUTE_MS } from "../src/shared/durations.ts";
import { ENV_FILE, main } from "./production.ts";
import { signIn } from "./station.ts";

const TIMEOUT_MS = 5 * MINUTE_MS;

/** Build one bounded NDJSON request at a time. FileHandle.readLines strips line endings. */
export async function* parts(
  lines: AsyncIterable<string> | Iterable<string>,
  max = IMPORT_MAX_BYTES,
): AsyncGenerator<string> {
  // Leave room for parsing on the Worker. A single larger row can use the full limit.
  const target = Math.min(max, IMPORT_MAX_BYTES / 2);
  let part: string[] = [],
    size = 0;
  for await (const line of lines) {
    if (!line.trim()) continue;
    const bytes = Buffer.byteLength(line) + 1;
    if (bytes > max) throw new Error(`Backup row too large for a ${max}-byte import.`);
    if (size && size + bytes > target) {
      yield part.join("");
      part = [];
      size = 0;
    }
    part.push(line, "\n");
    size += bytes;
  }
  if (part.length) yield part.join("");
}

/** GETs a path, or POSTs NDJSON to it. */
type Call = (path: string, body?: string) => Promise<Response>;

export async function backup(call: Call, folder: string): Promise<void> {
  const staging = folder + ".partial";
  mkdirSync(staging, { recursive: true, mode: 0o700 });
  for (const table of TABLES) {
    const res = await call(`${API.export}?table=${table}`);
    if (!res.ok || !res.body) throw new Error(`Export of ${table} failed (HTTP ${res.status}).`);
    const file = join(staging, `${table}.ndjson`);
    const source = Readable.fromWeb(res.body);
    let rows = 0;
    // Each exported record ends in LF, including the final one.
    source.on("data", (chunk: Buffer) => {
      for (const byte of chunk) if (byte === 10) rows++;
    });
    await pipeline(source, createWriteStream(file, { flags: "wx", mode: 0o600 }));
    console.log(`${table}: ${rows} rows`);
  }
  await rename(staging, folder);
  console.log(`Backed up to ${folder}`);
}

async function restoreTable(call: Call, table: Table, file: string): Promise<void> {
  let stored = 0;
  const input = await open(file);
  try {
    for await (const body of parts(input.readLines({ autoClose: false }))) {
      const res = await call(`${API.import}?table=${table}`, body);
      const answer = (await res.json().catch(() => ({}))) as { inserted?: number; error?: string };
      if (!res.ok) throw new Error(`Import of ${table} failed (HTTP ${res.status}): ${answer.error ?? "no answer"}`);
      if (!Number.isSafeInteger(answer.inserted) || answer.inserted == null || answer.inserted < 0)
        throw new Error(`Import of ${table} returned no valid row count.`);
      stored += answer.inserted;
    }
  } finally {
    await input.close();
  }
  console.log(`${table}: ${stored} rows stored`);
}

export async function restore(call: Call, folder: string): Promise<void> {
  if (basename(folder).endsWith(".partial")) throw new Error("Cannot restore an incomplete backup.");
  const files = TABLES.map((table) => ({ table, file: join(folder, `${table}.ndjson`) })).filter(({ file }) =>
    existsSync(file),
  );
  if (!files.length) throw new Error(`${folder} holds no table files.`);
  for (const { table, file } of files) await restoreTable(call, table, file);
}

if (import.meta.main)
  await main(async () => {
    const {
      values: { env, url },
      positionals: [command = "backup", folder],
    } = parseArgs({
      allowPositionals: true,
      options: { env: { type: "string", default: ENV_FILE }, url: { type: "string" } },
    });
    const { WORKER_URL, APP_PIN } = parseEnv(readFileSync(env, "utf8"));
    const address = url ?? WORKER_URL;
    if (!address || !APP_PIN) throw new Error(`Set WORKER_URL and APP_PIN in ${env}.`);
    const origin = new URL(address);
    const cookie = await signIn(origin, APP_PIN);
    const call: Call = (path, body) =>
      fetch(new URL(path, origin), {
        redirect: "error",
        method: body == null ? "GET" : "POST",
        body,
        headers: { Cookie: cookie, "Content-Type": "application/x-ndjson" },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    if (command === "backup") await backup(call, join("backups", new Date().toISOString().replace(/[:.]/g, "-")));
    else if (command === "restore" && folder) await restore(call, folder);
    else throw new Error("Usage: npm run backup [-- restore <folder>]");
  });
