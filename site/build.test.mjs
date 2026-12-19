import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { before, test } from "node:test";

const [owner, repo] = (process.env.GITHUB_REPOSITORY || "botnick/deyecloud").split("/");
const siteUrl = new URL((process.env.SITE_URL || `https://${owner}.github.io/${repo}/`).replace(/\/?$/, "/"));
const output = join(import.meta.dirname, "_site");
const read = (file) => readFileSync(join(output, file), "utf8");
const pages = ["", "docs/deploy/", "docs/architecture/"];

before(() => {
  execFileSync(process.execPath, [join(import.meta.dirname, "build.mjs")], {
    stdio: "inherit",
  });
});

test("serves the guides in English and keeps the old English URL working", () => {
  for (const page of pages) {
    const html = read(`${page}index.html`);
    assert.match(html, /<html lang="en">/);
    assert.ok(html.includes(`<link rel="canonical" href="${new URL(page, siteUrl)}">`));
  }
  assert.match(read("en/index.html"), /<meta http-equiv="refresh" content="0; url=\.\.\/">/);
  assert.ok(existsSync(join(output, ".nojekyll")));
});

test("resolves Markdown links, fragments, and assets on a Pages project path", () => {
  const home = read("index.html");
  assert.ok(home.includes('href="docs/deploy/#run-locally"'));
  assert.ok(read("docs/deploy/index.html").includes(`href="https://github.com/${owner}/${repo}/blob/main/.dev.vars.example"`));

  for (const page of [...pages, "en/", "404.html"]) {
    const html = read(page.endsWith(".html") ? page : `${page}index.html`);
    for (const [, href] of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
      const target = new URL(href, new URL(page, siteUrl));
      if (target.origin !== siteUrl.origin) continue;
      assert.ok(target.pathname.startsWith(siteUrl.pathname), `${page}: ${href} leaves the project path`);
      const file = target.pathname.slice(siteUrl.pathname.length);
      const path = file.endsWith("/") || !file ? `${file}index.html` : file;
      assert.ok(existsSync(join(output, path)), `${page}: ${href} does not exist`);
      if (target.hash) {
        assert.ok(read(path).includes(`id="${decodeURIComponent(target.hash.slice(1))}"`), `${page}: ${href} has no anchor`);
      }
    }
  }
});

test("publishes the English branding and retained, explicitly labeled legacy screenshots", () => {
  const home = read("index.html");
  assert.match(home, /<img src="\.\/public\/icon\.svg"[^>]*width="96"/);
  assert.match(home, /alt="Dashboard language: Ukrainian"/);
  assert.match(home, /archived captures show the previous Thai-language dashboard/);
  assert.match(home, /src="\.\/docs\/shots\/banner\.png"/);
  for (const file of ["banner.png", "home.png", "history.png", "card-year.png"]) {
    assert.ok(existsSync(join(output, "docs/shots", file)), `missing ${file}`);
  }
});

test("ships a locally hosted Mermaid renderer and keeps the diagram source as a fallback", () => {
  const overview = read("index.html");
  const architecture = read("docs/architecture/index.html");
  assert.match(overview, /class="language-mermaid">flowchart\b/);
  assert.match(overview, /src="\.\/node_modules\/mermaid\/mermaid\.min\.js"/);
  assert.match(architecture, /class="language-mermaid">flowchart\b/);
  assert.match(architecture, /src="\.\.\/\.\.\/node_modules\/mermaid\/mermaid\.min\.js"/);
  assert.doesNotMatch(read("docs/deploy/index.html"), /mermaid\.min\.js/);
});
