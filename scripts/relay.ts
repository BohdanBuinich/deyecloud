/* A relay for the Worker's Deye requests, for when Deye's CDN blocks Cloudflare. Publish it
   over HTTPS and set DEYE_RELAY_URL in .env.vars.

     node scripts/relay.ts     DEYE_APP_SECRET and DEYE_BASE_URL from the environment or
                               .dev.vars; PORT, default 47812

   It forwards the calls the Worker makes and nothing else, so it can never control the
   inverter. Callers show a key derived from DEYE_APP_SECRET. Bodies are never logged: they
   carry the password hash and tokens. */
import { existsSync, readFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { parseEnv } from "node:util";
import { relayKey, sameSecret } from "../src/worker/crypto.ts";

const FORWARDED = /^\/(account\/token|station\/[A-Za-z]+|device\/[A-Za-z]+|config\/battery)(\?[A-Za-z0-9=&_.-]*)?$/;
const MAX_BODY_BYTES = 64 * 1024;
const TIMEOUT_MS = 15_000;

/** The request's body, or null when it is larger than any call the Worker makes. */
async function readBody(req: IncomingMessage): Promise<Uint8Array<ArrayBuffer> | null> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) return null;
    chunks.push(chunk);
  }
  return new Uint8Array(Buffer.concat(chunks));
}

interface RelayOptions { base: string; appSecret: string; fetch?: typeof fetch; log?: (line: string) => void }

export function createRelay({ base, appSecret, fetch: send = fetch, log = () => {} }: RelayOptions): Server {
  const key = relayKey(appSecret);

  async function forward(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = req.url ?? "";
    const refuse = (status: number, reason: string) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify({ success: false, code: "relay", msg: `relay: ${reason}` }));
    };
    if (req.method !== "POST" || !FORWARDED.test(url)) return refuse(404, "not found");
    if (!sameSecret(String(req.headers["x-relay-key"] ?? ""), key)) return refuse(401, "bad key");

    const started = Date.now();
    const { authorization } = req.headers;
    try {
      const body = await readBody(req);
      if (!body) return refuse(413, "body too large");
      const answer = await send(base + url, {
        method: "POST", body, signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: { "content-type": "application/json", ...(authorization && { authorization }) },
      });
      const answered = new Uint8Array(await answer.arrayBuffer());
      res.writeHead(answer.status, { "content-type": answer.headers.get("content-type") ?? "application/json" });
      res.end(answered);
      log(`${url.split("?")[0]} ${answer.status} ${Date.now() - started}ms`);
    } catch (error) {
      log(`${url.split("?")[0]} ${error instanceof Error ? error.name : "error"}`);
      refuse(502, "Deye is unreachable");
    }
  }

  return createServer((req, res) => void forward(req, res));
}

if (import.meta.main) {
  const env = { ...(existsSync(".dev.vars") ? parseEnv(readFileSync(".dev.vars", "utf8")) : {}), ...process.env };
  const { DEYE_APP_SECRET: appSecret, DEYE_BASE_URL: base = "https://eu1-developer.deyecloud.com/v1.0" } = env;
  if (!appSecret) throw new Error("Set DEYE_APP_SECRET.");
  const port = Number(env.PORT ?? 47812);
  createRelay({ base, appSecret, log: (line) => console.log(new Date().toISOString(), line) })
    .listen(port, "127.0.0.1", () => console.log(`Relay on 127.0.0.1:${port} to ${base}`));
}
