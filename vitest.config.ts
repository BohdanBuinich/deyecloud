/* Test projects. Not vite.config.ts: that one loads the Cloudflare plugin for the app build.
   unit — pure modules and SQL on node:sqlite, in Node. */
import { defineConfig } from "vitest/config";

const define = { __APP_BUILD__: JSON.stringify("test") };

export default defineConfig({
  test: {
    projects: [
      {
        define,
        test: {
          name: "unit",
          environment: "node",
          include: ["src/**/*.test.ts"],
          exclude: ["src/**/*.worker.test.ts"],
        },
      },
    ],
  },
});
