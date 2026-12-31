/* The mock Deye over HTTP, for `npm run dev` and the browser tests. */
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { PreviewServer, ViteDevServer } from "vite";
import { handleDeye } from "./deye.ts";

const PORT = 8788;

async function answer(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  const { authorization } = req.headers;
  const response = await handleDeye(
    new Request(`http://127.0.0.1:${PORT}${req.url}`, {
      method: req.method,
      headers: authorization ? { authorization } : {},
      body: chunks.length ? Buffer.concat(chunks) : undefined,
    }),
  );
  // No keep-alive: Node drops idle connections after 5 s, and workerd would reuse one
  // it dropped ("Network connection lost").
  res.writeHead(response.status, { ...Object.fromEntries(response.headers), Connection: "close" });
  res.end(Buffer.from(await response.arrayBuffer()));
}

/** Vite owns the mock for the lifetime of its dev or preview server. */
export async function startMockDeye({ httpServer }: ViteDevServer | PreviewServer): Promise<void> {
  if (!httpServer || process.env.DEYE_BASE_URL) return;
  const server = createServer((req, res) => {
    answer(req, res).catch(() => res.writeHead(500).end());
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(PORT, "127.0.0.1", resolve);
  });
  httpServer.once("close", () => server.close());
  console.log(`Mock Deye on http://127.0.0.1:${PORT}/v1.0`);
}
