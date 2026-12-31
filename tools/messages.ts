/* Precompiles the UI messages at build time, so the page ships the parsed messages and
   intl-messageformat without its ICU parser. `import messages from "virtual:messages"`
   gives { locale: { id: AST } }. The tables are plain TypeScript that Node imports. */
import { pathToFileURL } from "node:url";
import { parse } from "@formatjs/icu-messageformat-parser";
import type { Plugin } from "vite";

const ID = "virtual:messages";
const RESOLVED = `\0${ID}`;

export function precompiledMessages(tables: Record<string, string>): Plugin {
  return {
    name: "precompiled-messages",
    resolveId: (id) => (id === ID ? RESOLVED : null),
    async load(id) {
      if (id !== RESOLVED) return null;
      const out: Record<string, Record<string, unknown>> = {};
      for (const [locale, file] of Object.entries(tables)) {
        this.addWatchFile(file);
        const module = (await import(`${pathToFileURL(file).href}?v=${Date.now()}`)) as Record<
          string,
          Record<string, string>
        >;
        const table = module[locale];
        if (!table) throw new Error(`${file} must export \`${locale}\``);
        out[locale] = Object.fromEntries(Object.entries(table).map(([key, text]) => [key, parse(text)]));
      }
      return `export default ${JSON.stringify(out)};`;
    },
  };
}

/** The app's message tables. */
export const MESSAGE_TABLES = {
  uk: new URL("../src/client/i18n/messages.uk.ts", import.meta.url).pathname,
  en: new URL("../src/client/i18n/messages.en.ts", import.meta.url).pathname,
};
