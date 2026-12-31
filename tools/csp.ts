/* The page's Content-Security-Policy, written into the built `_headers` after the build:
   scripts only from the app's origin, plus the page's inline scripts by their hashes, so
   a change to one changes the policy with it. */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Plugin } from "vite";

const INLINE_SCRIPT = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g;

/** The policy for a built page: every inline script is allowed by its SHA-256. */
export function contentSecurityPolicy(html: string): string {
  const hashes = [...html.matchAll(INLINE_SCRIPT)].map(
    (m) => `'sha256-${createHash("sha256").update(m[1]).digest("base64")}'`,
  );
  return [
    "default-src 'self'",
    `script-src 'self' ${hashes.join(" ")}`.trim(),
    // Preact sets style properties from code; the CSS itself is a file.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    "connect-src 'self'",
    "worker-src 'self'",
    "manifest-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'none'",
    "form-action 'self'",
  ].join("; ");
}

/** Replaces the Content-Security-Policy line of a `_headers` file. */
export function withPolicy(headers: string, policy: string): string {
  const line = /^(\s+)Content-Security-Policy:.*$/m;
  if (!line.test(headers)) throw new Error("_headers has no Content-Security-Policy line to fill");
  return headers.replace(line, `$1Content-Security-Policy: ${policy}`);
}

export function contentSecurityPolicyHeaders(): Plugin {
  return {
    name: "content-security-policy",
    apply: "build",
    applyToEnvironment: (environment) => environment.name === "client",
    closeBundle: {
      order: "post",
      handler() {
        const outDir = this.environment.config.build.outDir;
        const policy = contentSecurityPolicy(readFileSync(join(outDir, "index.html"), "utf8"));
        const file = join(outDir, "_headers");
        writeFileSync(file, withPolicy(readFileSync(file, "utf8"), policy));
      },
    },
  };
}
