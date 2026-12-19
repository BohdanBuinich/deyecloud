import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { cloudflare } from "@cloudflare/vite-plugin";
import { VitePWA } from "vite-plugin-pwa";
import { localized, selectLocale } from "./src/locales/config";
import { shellCatalog } from "./src/locales/shell";

export default defineConfig(({ mode }) => {
  const language = selectLocale(loadEnv(mode, process.cwd(), "VITE_").VITE_APP_LOCALE);
  const { name, shortName, description } = localized(shellCatalog, language).app;
  return {
    server: { host: "127.0.0.1", port: 5174, strictPort: true },
    build: {
      // Keep Meteocons weather SVGs as real files (not inlined data-URIs) so their
      // SMIL <animate> reliably plays inside <img> and they get precached for offline.
      assetsInlineLimit: (file) => (file.includes("@meteocons") ? false : undefined),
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
      react(),
      tailwindcss(),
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
          background_color: "#f5f5f6",
          theme_color: "#f5f5f6",
          icons: [
            { src: "/pwa-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
            { src: "/pwa-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
            { src: "/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
            { src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
          ],
        },
        workbox: {
          // Precache everything needed to render fully offline — including the bundled
          // fonts/images too (default only globs js/css/html)
          globPatterns: ["**/*.{js,css,html,svg,webp,png,ico,woff,woff2}"],
          globIgnores: ["pwa-512.png", "maskable-512.png"], // install icons: the browser fetches them itself; not needed offline (−184 KB on first visit)
          // Never serve the SPA shell for API calls; let them hit the Worker.
          navigateFallbackDenylist: [/^\/api\//],
        },
        devOptions: { enabled: false },
      }),
    ],
  };
});
