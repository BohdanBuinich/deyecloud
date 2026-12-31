import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { TABLES } from "../src/shared/contract/backup.ts";
import { backup, parts, restore } from "./backup.ts";

describe("parts", () => {
  it("splits NDJSON at whole lines, each part under the limit, losing nothing", async () => {
    const lines = Array.from({ length: 50 }, (_, i) => JSON.stringify({ ts: i, pad: "x".repeat(i % 7) }));
    const out = await Array.fromAsync(parts(lines, 100));
    expect(out.length).toBeGreaterThan(1);
    for (const p of out) expect(Buffer.byteLength(p)).toBeLessThanOrEqual(100);
    expect(out.join("").split("\n").filter(Boolean)).toEqual(lines);
  });

  it("keeps a file that fits as one part", async () => {
    expect(await Array.fromAsync(parts(['{"a":1}', '{"a":2}']))).toEqual(['{"a":1}\n{"a":2}\n']);
  });

  it("counts UTF-8 bytes including the newline, and skips empty rows", async () => {
    const row = '"Київ"';
    const bytes = Buffer.byteLength(row) + 1;
    expect(await Array.fromAsync(parts([row, "", row], bytes))).toEqual([row + "\n", row + "\n"]);
    await expect(Array.fromAsync(parts([row], bytes - 1))).rejects.toThrow(/too large/);
  });

  it("starts sending before the input is exhausted", async () => {
    let read = 0;
    async function* source() {
      for (let i = 0; i < 100; i++) {
        read++;
        yield "{}";
      }
    }
    const chunks = parts(source(), 6);
    expect((await chunks.next()).value).toBe("{}\n{}\n");
    expect(read).toBeLessThan(100);
    await chunks.return(undefined);
  });
});

function temporaryFolder(onTestFinished: (cleanup: () => void) => void) {
  const root = mkdtempSync(join(tmpdir(), "deye-backup-test-"));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  return join(root, "backup");
}

it("round-trips UTF-8 files through the streaming backup and restore commands", async ({ onTestFinished }) => {
  const folder = temporaryFolder(onTestFinished);
  const line = '{"name":"Київ"}\n';
  await backup(async () => new Response(line.repeat(5000)), folder);
  const uploaded = new Map<string, string | undefined>();
  await restore(async (path, body) => {
    uploaded.set(path, body);
    return Response.json({ inserted: 5000 });
  }, folder);
  for (const table of TABLES) {
    const file = readFileSync(join(folder, table + ".ndjson"), "utf8");
    expect(file).toBe(line.repeat(5000));
    expect(uploaded.get("/api/_import?table=" + table)).toBe(file);
  }
});

it("keeps a failed export separate from complete backups", async ({ onTestFinished }) => {
  const folder = temporaryFolder(onTestFinished);
  await expect(backup(async () => new Response(null, { status: 503 }), folder)).rejects.toThrow("HTTP 503");
  expect(existsSync(folder)).toBe(false);
  await expect(restore(async () => Response.json({}), folder + ".partial/")).rejects.toThrow("incomplete");
});
