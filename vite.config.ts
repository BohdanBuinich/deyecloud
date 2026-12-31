import { cloudflare } from "@cloudflare/vite-plugin";
import { defineConfig, loadEnv } from "vite";
import { VitePWA } from "vite-plugin-pwa";
import { startMockDeye } from "./mock/server.ts";
import { localized, selectLocale } from "./src/shared/locales/config.ts";
import { shellCatalog } from "./src/shared/locales/shell.ts";
import { LOGO } from "./src/shared/logo.ts";
import { BAR_COLOUR, STORAGE_KEYS, viewport } from "./src/shared/page.ts";
import { buildId } from "./tools/buildId.ts";
import { contentSecurityPolicyHeaders } from "./tools/csp.ts";
import { MESSAGE_TABLES, precompiledMessages } from "./tools/messages.ts";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  const language = selectLocale(env.VITE_APP_LOCALE);
  const { app: shell, notOpened } = localized(shellCatalog, language);
  const { name, description } = shell;
  // Home-screen label; a building-specific one stays in an ignored .env.local.
  const shortName = env.VITE_APP_SHORT_NAME?.trim() || shell.shortName;
  // A release chooses its id (scripts/deploy.ts), so it can wait for production to answer with it.
  const build = mode === "development" ? "dev" : (process.env.APP_BUILD ?? buildId());
  return {
    define: { __APP_BUILD__: JSON.stringify(build) },
    server: { host: "127.0.0.1", port: 5174, strictPort: true },
    optimizeDeps: { entries: ["index.html"] },
    oxc: { jsx: { runtime: "automatic", importSource: "preact" } },
    resolve: {
      // Messages are parsed at build time (tools/messages.ts); the page needs no ICU parser.
      alias: [
        {
          find: /^@formatjs\/icu-messageformat-parser$/,
          replacement: "@formatjs/icu-messageformat-parser/no-parser.js",
        },
      ],
    },
    environments: {
      client: {
        build: {
          assetsDir: "static",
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
        name: "page-values",
        transformIndexHtml: {
          order: "pre",
          handler: (html) =>
            Object.entries({
              APP_LANGUAGE: language,
              APP_SHORT_NAME: shortName,
              APP_NAME: name,
              NOT_OPENED_TITLE: notOpened.title,
              NOT_OPENED_TEXT: notOpened.text,
              NOT_OPENED_RETRY: notOpened.retry,
              LOGO_HOUSE: LOGO.house,
              LOGO_BOLT: LOGO.bolt,
              LOGO_GROUND: LOGO.ground,
              THEME_KEY: STORAGE_KEYS.theme,
              VIEWPORT: viewport(false),
              BAR_LIGHT: BAR_COLOUR.light,
              BAR_DARK: BAR_COLOUR.dark,
            }).reduce((page, [key, text]) => page.replaceAll(`%${key}%`, text), html),
        },
      },
      precompiledMessages(MESSAGE_TABLES),
      contentSecurityPolicyHeaders(),
      { name: "mock-deye", configureServer: startMockDeye, configurePreviewServer: startMockDeye },
      // The browser tests start from an empty station, not from what local work left behind.
      cloudflare({ persistState: process.env.STATION_STATE !== "memory" }),
      VitePWA({
        injectRegister: false, // src/client/app/serviceWorker.ts registers it
        includeAssets: ["icon.svg", "favicon.svg", "apple-touch-icon.png", "favicon-32.png", "robots.txt"],
        manifest: {
          name,
          short_name: shortName,
          description,
          lang: language,
          start_url: "/",
          scope: "/",
          display: "standalone",
          orientation: "portrait",
          background_color: BAR_COLOUR.light,
          theme_color: BAR_COLOUR.light,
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
          rollupFormat: "iife", // register("/sw.js") loads a single classic script.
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
