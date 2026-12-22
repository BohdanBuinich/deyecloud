/* The service worker, on the built app behind a server that can fail or go silent. */
import { expect, test, type Page } from "@playwright/test";
import { AppServer } from "./support/appServer";

const PAGES = ["/", "/history"];
const server = new AppServer();

test.beforeAll(() => server.start());
test.afterAll(() => { server.stop(); });

test.beforeEach(async ({ page }) => {
  server.reset();
  await page.goto(server.origin);
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  server.asked = [];
});

async function opens(page: Page, path: string) {
  await page.goto(server.origin + path);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
}

test("asks the network for every page while it answers", async ({ page }) => {
  for (const path of PAGES) await opens(page, path);
  expect(server.asked).toEqual(PAGES);
});

test("opens without a network", async ({ page, context }) => {
  await context.setOffline(true);
  for (const path of PAGES) await opens(page, path);
});

test("opens the saved app when the server errs or does not answer in 3 s", async ({ page }) => {
  server.pages = "refused";
  await opens(page, "/");
  server.pages = "silent";
  await opens(page, "/");
  expect(server.asked).toEqual(["/", "/"]);
});
