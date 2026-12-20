/* The mock Deye over HTTP, for `npm run dev` and the browser tests.
   node mock/server.mjs [port]   (default 8788; base URL http://127.0.0.1:<port>/v1.0) */
import { createServer } from "node:http";
import { handleDeye } from "./deye.mjs";

export function startMockDeye(port = 8788) {
  const answer = async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const request = new Request(`http://127.0.0.1:${port}${req.url}`, {
      method: req.method,
      headers: Object.entries(req.headers).flatMap(([k, v]) => (typeof v === "string" ? [[k, v]] : [])),
      body: chunks.length ? Buffer.concat(chunks) : undefined,
    });
    const response = await handleDeye(request);
    // No keep-alive: Node drops idle connections after 5 s, and workerd would reuse one
    // it dropped ("Network connection lost").
    res.writeHead(response.status, { ...Object.fromEntries(response.headers), Connection: "close" });
    res.end(Buffer.from(await response.arrayBuffer()));
  };
  const server = createServer((req, res) => {
    answer(req, res).catch(() => { res.writeHead(500); res.end(); });
  });
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve(server)));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const port = Number(process.argv[2] ?? 8788);
  await startMockDeye(port);
  console.log(`Mock Deye on http://127.0.0.1:${port}/v1.0`);
}
