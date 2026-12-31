import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { marked, Renderer, TextRenderer } from "marked";

const root = path.resolve(import.meta.dirname, "..");
const output = path.join(import.meta.dirname, "_site");
const [owner, repo] = (process.env.GITHUB_REPOSITORY || "BohdanBuinich/deyecloud").split("/");
const repository = `https://github.com/${owner}/${repo}`;
const site = new URL((process.env.SITE_URL || `https://${owner}.github.io/${repo}/`).replace(/\/?$/, "/"));
const sources = "https://repo.invalid";
const pages = [
  { file: "README.md", route: "", label: "Overview" },
  { file: "DEPLOY.md", route: "docs/deploy/", label: "Deployment" },
  { file: "ARCHITECTURE.md", route: "docs/architecture/", label: "Architecture" },
];
const assets = new Set();
const mermaidBundle = "node_modules/mermaid/mermaid.min.js";
/** GitHub's note boxes: a quote that starts with [!NOTE] and so on. */
const ALERT = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*/;

const escapeHtml = (text) =>
  text.replace(
    /[&<>"]/g,
    (char) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
      })[char],
  );
const localLink = (from, to) => {
  const relative = path.posix.relative(from || ".", to || ".");
  return relative ? `${relative}/` : "./";
};

function rewriteLink(href, file, route) {
  if (/^(?:#|https?:|mailto:)/i.test(href)) return href;
  const target = new URL(href, `${sources}/${file}`);
  if (target.origin !== sources) return null;
  const source = decodeURI(target.pathname.slice(1));
  const doc = pages.find((page) => page.file === source);
  let dest = doc ? localLink(route, doc.route) : `${repository}/blob/main${target.pathname}`;
  if (source === "public/icon.svg" || /^docs\/shots\/[a-z0-9-]+\.png$/.test(source)) {
    assets.add(source);
    dest = localLink(route, "") + source;
  }
  return dest + target.search + target.hash;
}

function renderGuide({ file, route }) {
  const markdown = readFileSync(path.join(root, file), "utf8");
  const headings = new Set();
  const textRenderer = new TextRenderer();
  const renderer = new (class extends Renderer {
    heading({ tokens, depth }) {
      const text = this.parser.parseInline(tokens, textRenderer);
      const slug = text
        .toLowerCase()
        .replace(/[^\p{L}\p{M}\p{N}\s_-]/gu, "")
        .replace(/\s/g, "-");
      let id = slug;
      for (let n = 1; headings.has(id); n++) id = `${slug}-${n}`;
      headings.add(id);
      return `<h${depth} id="${id}">${this.parser.parseInline(tokens)}</h${depth}>\n`;
    }

    link(token) {
      const href = rewriteLink(token.href, file, route);
      return href == null ? this.parser.parseInline(token.tokens) : super.link({ ...token, href });
    }

    image(token) {
      const href = rewriteLink(token.href, file, route);
      return href == null ? escapeHtml(token.text) : super.image({ ...token, href });
    }

    blockquote(token) {
      const [, kind] = ALERT.exec(token.text) ?? [];
      if (!kind) return super.blockquote(token);
      const body = this.parser.parse(marked.lexer(token.text.replace(ALERT, "")));
      return `<aside class="alert ${kind.toLowerCase()}"><p class="alert-title">${kind[0]}${kind.slice(1).toLowerCase()}</p>\n${body}</aside>\n`;
    }

    html({ text }) {
      return text.replace(
        /\b(src|href)="([^"]+)"/g,
        (_, name, href) => `${name}="${escapeHtml(rewriteLink(href, file, route) ?? "")}"`,
      );
    }
  })();

  const tokens = marked.lexer(markdown);
  const title = tokens.find((token) => token.type === "heading" && token.depth === 1)?.text;
  if (!title) throw new Error(`${file} needs a level-one heading`);
  return {
    title,
    content: marked.parser(tokens, { renderer }),
    hasDiagram: tokens.some((token) => token.type === "code" && token.lang === "mermaid"),
  };
}

function layout({ title, route, content, file, hasDiagram, notFound = false }) {
  const url = (target) => (notFound ? new URL(target, site).pathname : localLink(route, target));
  const styleUrl = notFound ? new URL("style.css", site).pathname : `${url("")}style.css`;
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(route || notFound ? `${title} · Deye Backup Power Monitor` : title)}</title>
  ${notFound ? '<meta name="robots" content="noindex">' : `<link rel="canonical" href="${escapeHtml(new URL(route, site).href)}">`}
  <link rel="stylesheet" href="${escapeHtml(styleUrl)}">
</head>
<body>
  <a class="skip" href="#content">Skip to content</a>
  <header class="site-header">
    <div class="frame header-inner">
      <a class="brand" href="${url("")}">Deye Backup Power Monitor</a>
      <nav aria-label="Main navigation">
        ${pages.map((page) => `<a href="${url(page.route)}"${file === page.file ? ' aria-current="page"' : ""}>${page.label}</a>`).join("\n        ")}
        <a href="${escapeHtml(repository)}">GitHub</a>
      </nav>
    </div>
  </header>
  <main id="content" class="frame" tabindex="-1">
    <article${file === "README.md" ? ' class="overview"' : ""}>
${content}
    </article>
  </main>
  ${file ? `<footer class="frame site-footer"><a href="${escapeHtml(`${repository}/blob/main/${file}`)}">View this page on GitHub</a></footer>` : ""}
  ${
    hasDiagram
      ? `<script defer src="${url("")}${mermaidBundle}"></script>
  <script>
    document.addEventListener("DOMContentLoaded", async () => {
      if (!window.mermaid) return;
      window.mermaid.initialize({ startOnLoad: false, securityLevel: "strict", htmlLabels: false, theme: "neutral" });
      for (const [i, code] of document.querySelectorAll("code.language-mermaid").entries()) {
        try {
          const { svg } = await window.mermaid.render("diagram-" + i, code.textContent);
          const figure = document.createElement("figure");
          figure.className = "diagram";
          figure.tabIndex = 0;
          figure.innerHTML = svg;
          // A wide diagram scrolls on a phone; a narrow one keeps its own size.
          const drawing = figure.firstElementChild;
          drawing.style.minWidth = "min(" + drawing.style.maxWidth + ", 36rem)";
          code.parentElement.replaceWith(figure);
        } catch (error) {
          console.warn("Could not render a Mermaid diagram:", error);
        }
      }
    });
  </script>`
      : ""
  }
</body>
</html>
`;
}

function destination(file) {
  const dest = path.join(output, file);
  mkdirSync(path.dirname(dest), { recursive: true });
  return dest;
}
const write = (file, contents) => writeFileSync(destination(file), contents);

const guides = pages.map((page) => ({ ...page, ...renderGuide(page) }));
rmSync(output, { recursive: true, force: true });
for (const guide of guides) write(`${guide.route}index.html`, layout(guide));
copyFileSync(path.join(import.meta.dirname, "style.css"), destination("style.css"));
for (const asset of assets) copyFileSync(path.join(root, asset), destination(asset));
if (guides.some((guide) => guide.hasDiagram)) {
  const mermaid = path.join(import.meta.dirname, "node_modules/mermaid");
  copyFileSync(path.join(mermaid, "dist/mermaid.min.js"), destination(mermaidBundle));
  copyFileSync(path.join(mermaid, "LICENSE"), destination("node_modules/mermaid/LICENSE"));
}
write(
  "404.html",
  layout({
    title: "Page not found",
    content: `<h1>Page not found</h1>\n<p><a href="${escapeHtml(site.pathname)}">Back to the documentation home</a></p>`,
    notFound: true,
  }),
);
write(
  "en/index.html",
  `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta http-equiv="refresh" content="0; url=../">
  <link rel="canonical" href="${escapeHtml(site.href)}">
  <title>Documentation moved · Deye Backup Power Monitor</title>
</head>
<body>
  <main><p>The English documentation has moved to the <a href="../">project home</a>.</p></main>
</body>
</html>
`,
);
write(
  "sitemap.xml",
  `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${pages.map(({ route }) => `  <url><loc>${escapeHtml(new URL(route, site).href)}</loc></url>`).join("\n")}
</urlset>
`,
);
write(".nojekyll", "");
console.log("Built English documentation in site/_site");
