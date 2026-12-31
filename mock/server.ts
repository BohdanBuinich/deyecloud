/* The mock Deye over HTTP, for `npm run dev` and the browser tests. */
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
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

export async function startMockDeye(): Promise<void> {
  const server = createServer((req, res) => {
    answer(req, res).catch(() => res.writeHead(500).end());
  });
  await new Promise<void>((resolve) => {
    server.listen(PORT, "127.0.0.1", resolve);
  });
  console.log(`Mock Deye on http://127.0.0.1:${PORT}/v1.0`);
}
