/* `npm run dev`: the app's dev server against the mock Deye, so local work needs no Deye
   account. Set DEYE_BASE_URL to work against a real one instead. */
import { spawn } from "node:child_process";
import { startMockDeye } from "./server.mjs";

const port = 8788;
if (!process.env.DEYE_BASE_URL) {
  await startMockDeye(port);
  console.log(`Mock Deye on http://127.0.0.1:${port}/v1.0`);
}
const dev = spawn("npx", ["cf", "dev", ...process.argv.slice(2)], { stdio: "inherit" });
dev.on("exit", (code) => process.exit(code ?? 0));
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => dev.kill(signal));
