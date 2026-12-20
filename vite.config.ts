import { execFileSync } from "node:child_process";
import { defineConfig, loadEnv } from "vite";
import { cloudflare } from "@cloudflare/vite-plugin";
import { VitePWA } from "vite-plugin-pwa";
import { localized, selectLocale } from "./src/shared/locales/config.ts";
import { shellCatalog } from "./src/shared/locales/shell.ts";
import { contentSecurityPolicyHeaders } from "./tools/csp.ts";
import { MESSAGE_TABLES, precompiledMessages } from "./tools/messages.ts";

/** One id for the app and the Worker of a build: UTC time and the commit, or the id
    scripts/deploy.mjs chose, so it can wait for production to answer with it. */
function buildId(mode: string): string {
  if (mode === "development") return "dev";
  if (process.env.APP_BUILD) return process.env.APP_BUILD;
  let commit = "nogit";
  try { commit = execFileSync("git", ["rev-parse", "--short", "HEAD"], { encoding: "utf8" }).trim(); } catch { /* not a checkout */ }
  return `${new Date().toISOString().replace(/[-:]/g, "").slice(0, 13)}-${commit}`;
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  const language = selectLocale(env.VITE_APP_LOCALE);
  const shell = localized(shellCatalog, language).app;
  const { name, description } = shell;
  // Home-screen label; a building-specific one stays in an ignored .env.local.
  const shortName = env.VITE_APP_SHORT_NAME?.trim() || shell.shortName;
  return {
    define: { __APP_BUILD__: JSON.stringify(buildId(mode)) },
    server: { host: "127.0.0.1", port: 5174, strictPort: true },
    optimizeDeps: { entries: ["index.html"] },
    oxc: { jsx: { runtime: "automatic", importSource: "preact" } },
    resolve: {
      // Messages are parsed at build time (tools/messages.ts); the page needs no ICU parser.
      alias: [{ find: /^@formatjs\/icu-messageformat-parser$/, replacement: "@formatjs/icu-messageformat-parser/no-parser.js" }],
    },
    environments: {
      client: {
        build: {
          rolldownOptions: {
            output: {
              // Libraries change rarely: a deploy of app code leaves their chunk cached.
              codeSplitting: { groups: [{ name: "vendor", test: /[\\/]node_modules[\\/]/ }] },
            },
          },
        },
      },
    },
    plugins: [
      {
        name: "app-language",
        transformIndexHtml: {
          order: "pre",
          handler: (html) => html.replace("%APP_LANGUAGE%", language)
            .replace("%APP_SHORT_NAME%", shortName)
            .replace("%APP_NAME%", name),
        },
      },
      precompiledMessages(MESSAGE_TABLES),
      contentSecurityPolicyHeaders(),
      cloudflare(),
      VitePWA({
        registerType: "autoUpdate",
        includeAssets: ["icon.svg", "apple-touch-icon.png", "favicon-32.png", "favicon-16.png", "robots.txt"],
        manifest: {
          name,
          short_name: shortName,
          description,
          lang: language,
          start_url: "/",
          scope: "/",
          display: "standalone",
          orientation: "portrait",
          background_color: "#f3f1ec",
          theme_color: "#f3f1ec",
          icons: [
            { src: "/pwa-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
            { src: "/pwa-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
            { src: "/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
            { src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
          ],
        },
        // Our own worker (src/sw.ts): pages from the network, the precache only offline.
        strategies: "injectManifest",
        srcDir: "src",
        filename: "sw.ts",
        injectManifest: {
          // Precache everything needed to render fully offline — including the bundled
          // fonts/images too (default only globs js/css/html)
          globPatterns: ["**/*.{js,css,html,svg,webp,png,ico,woff,woff2}"],
          // install icons: the browser fetches them itself; not needed offline (−184 KB on first visit).
          // Font subsets for scripts the Ukrainian UI never shows load on demand via unicode-range.
          globIgnores: ["pwa-512.png", "maskable-512.png", "**/*-{greek,vietnamese,latin-ext,cyrillic-ext}-*.woff2"],
        },
        devOptions: { enabled: false },
      }),
    ],
  };
});
