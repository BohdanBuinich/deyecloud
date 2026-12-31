/* The built app behind a server of the test's own, which can fail, go silent, or release
   a new version: the same app under another build id and other file names. */
import { createServer, request, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { test } from "@playwright/test";
import { PREVIEW_URL } from "../../playwright.config";
import { API, BUILD_HEADER } from "../../src/shared/api";

const PAGES = ["/", "/history", "/inverter"];
const NEXT_BUILD = "next-build",
  NEXT_ENTRY = "next-entry.js";

class AppServer {
  origin = "";
  /** Pages asked for since the test started. */
  asked: string[] = [];
  pages: "answered" | "refused" | "silent" = "answered";
  /** Whether app files can be downloaded. */
  files: "answered" | "refused" = "answered";
  private released = false;
  private server: Server | null = null;
  private build = "";
  private entry = "";

  async start(): Promise<void> {
    this.build = (await fetch(`${PREVIEW_URL}${API.ping}`)).headers.get(BUILD_HEADER) ?? "";
    this.entry = /src="\/static\/([^"]+\.js)"/.exec(await (await fetch(PREVIEW_URL)).text())?.[1] ?? "";
    if (!this.build || !this.entry) throw new Error("The built app names no build or no entry file");
    this.server = createServer((req, res) => {
      this.answer(req, res);
    });
    this.server.on("upgrade", (_req, socket) => socket.destroy()); // the page falls back to HTTP
    await new Promise<void>((resolve) => {
      this.server!.listen(0, "127.0.0.1", resolve);
    });
    this.origin = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }

  stop(): void {
    this.server?.closeAllConnections();
    this.server?.close();
  }

  reset(): void {
    this.asked = [];
    this.pages = this.files = "answered";
    this.released = false;
  }

  /** Puts a new version on the server. */
  release(): void {
    this.released = true;
  }

  /** Which version's entry file a page runs. */
  isLatest(entry: string): boolean {
    return entry.endsWith(NEXT_ENTRY) === this.released;
  }

  private answer(req: IncomingMessage, res: ServerResponse): void {
    const path = req.url ?? "/";
    if (PAGES.includes(path)) {
      this.asked.push(path);
      if (this.pages === "silent") return;
      if (this.pages === "refused") {
        res.writeHead(502).end("bad gateway");
        return;
      }
    }
    if (this.files === "refused" && path.endsWith(".js")) {
      res.writeHead(503).end("unavailable");
      return;
    }
    const target = PREVIEW_URL + path.replace(NEXT_ENTRY, this.entry);
    req.pipe(
      request(target, { method: req.method, headers: { ...req.headers, "accept-encoding": "identity" } }, (answer) => {
        const chunks: Buffer[] = [];
        answer.on("data", (chunk: Buffer) => chunks.push(chunk));
        answer.on("end", () => {
          this.send(res, answer, Buffer.concat(chunks));
        });
      }).on("error", () => res.destroy()),
    );
  }

  private send(res: ServerResponse, answer: IncomingMessage, body: Buffer): void {
    const { "content-length": _length, "transfer-encoding": _encoding, etag: _etag, ...headers } = answer.headers;
    const isText = /text|javascript|json/.test(headers["content-type"] ?? "");
    res.writeHead(
      answer.statusCode ?? 502,
      Object.fromEntries(
        Object.entries(headers).map(([name, value]) => [
          name,
          name === BUILD_HEADER.toLowerCase() ? this.version(String(value)) : value,
        ]),
      ),
    );
    res.end(isText ? this.version(body.toString()) : body);
  }

  /** A text of the built app as the version on the server has it. */
  private version(text: string): string {
    return this.released ? text.replaceAll(this.build, NEXT_BUILD).replaceAll(this.entry, NEXT_ENTRY) : text;
  }
}

/** The server for the tests of a file. Each starts on a page the service worker already controls. */
export function withAppServer(): AppServer {
  const server = new AppServer();
  test.beforeAll(() => server.start());
  test.afterAll(() => {
    server.stop();
  });
  test.beforeEach(async ({ page }) => {
    server.reset();
    await page.goto(server.origin);
    await page.waitForFunction(() => navigator.serviceWorker.controller);
    server.asked = [];
  });
  return server;
}
