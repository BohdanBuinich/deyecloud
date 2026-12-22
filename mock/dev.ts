/* `npm run dev`: the app's dev server against the mock Deye, so local work needs no Deye
   account. Set DEYE_BASE_URL to work against a real one instead. */
import { spawn } from "node:child_process";
import { startMockDeye } from "./server.ts";

if (!process.env.DEYE_BASE_URL) await startMockDeye();
const dev = spawn("npx", ["cf", "dev", ...process.argv.slice(2)], { stdio: "inherit" });
dev.on("exit", (code) => process.exit(code ?? 0));
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => dev.kill(signal));
