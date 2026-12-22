/* The service worker, on the built app behind a server that can fail or go silent. */
import { createServer, request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test, type Page } from "@playwright/test";
import { PREVIEW_URL } from "../playwright.config";

const PAGES = ["/", "/history"];

let server: Server;
let origin = "";
let pages: "answered" | "refused" | "silent" = "answered";
let asked: string[] = [];

test.beforeAll(async () => {
  server = createServer((req, res) => {
    const path = req.url ?? "/";
    if (PAGES.includes(path)) {
      asked.push(path);
      if (pages === "silent") return;
      if (pages === "refused") { res.writeHead(502).end("bad gateway"); return; }
    }
    req.pipe(request(PREVIEW_URL + path, { method: req.method, headers: req.headers }, (answer) => {
      res.writeHead(answer.statusCode ?? 502, answer.headers);
      answer.pipe(res);
    }).on("error", () => res.destroy()));
  });
  await new Promise<void>((resolve) => { server.listen(0, "127.0.0.1", resolve); });
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
test.afterAll(() => { server.closeAllConnections(); server.close(); });

test.beforeEach(async ({ page }) => {
  pages = "answered";
  await page.goto(origin);
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  asked = [];
});

async function opens(page: Page, path: string) {
  await page.goto(origin + path);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
}

test("asks the network for every page while it answers", async ({ page }) => {
  for (const path of PAGES) await opens(page, path);
  expect(asked).toEqual(PAGES);
});

test("opens without a network", async ({ page, context }) => {
  await context.setOffline(true);
  for (const path of PAGES) await opens(page, path);
});

test("opens the saved app when the server errs or does not answer in 3 s", async ({ page }) => {
  pages = "refused";
  await opens(page, "/");
  pages = "silent";
  await opens(page, "/");
  expect(asked).toEqual(["/", "/"]);
});
