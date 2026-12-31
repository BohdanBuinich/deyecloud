import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { contentSecurityPolicy, withPolicy } from "./csp";

const sha = (s: string) => `'sha256-${createHash("sha256").update(s).digest("base64")}'`;

describe("contentSecurityPolicy", () => {
  it("allows the app's own scripts and each inline script by its exact hash", () => {
    const inline = "\n      try { document.documentElement.dataset.theme = 'dark'; } catch (e) {}\n    ";
    const policy = contentSecurityPolicy(
      `<head><script type="module" crossorigin src="/assets/index.js"></script></head><body><script>${inline}</script></body>`,
    );
    expect(policy).toContain(`script-src 'self' ${sha(inline)};`);
    expect(policy).not.toContain("unsafe-eval");
    expect(policy).toContain("frame-ancestors 'none'");
    expect(policy).toContain("base-uri 'none'");
  });
});

describe("withPolicy", () => {
  it("fills the Content-Security-Policy line and keeps the rest", () => {
    const headers =
      "/*\n  X-Frame-Options: DENY\n  Content-Security-Policy: frame-ancestors 'none'\n\n/sw.js\n  Cache-Control: no-cache\n";
    expect(withPolicy(headers, "default-src 'self'")).toBe(
      headers.replace("frame-ancestors 'none'", "default-src 'self'"),
    );
  });

  it("refuses a file without the line, so the policy is never silently missing", () => {
    expect(() => withPolicy("/*\n  X-Frame-Options: DENY\n", "x")).toThrow(/no Content-Security-Policy line/);
  });
});
