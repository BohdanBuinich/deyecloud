/* A new version is released while people have the app: the built app, in Chrome. */
import { expect, test, type Page } from "@playwright/test";
import { uk } from "../src/client/i18n/messages.uk";
import { AppServer } from "./support/appServer";

const server = new AppServer();

test.beforeAll(() => server.start());
test.afterAll(() => {
  server.stop();
});

const entry = (page: Page) =>
  page.evaluate(() => document.querySelector<HTMLScriptElement>("script[src*='/static/']")!.src);
const updateScreen = (page: Page) => page.getByRole("alertdialog", { name: uk["update.title"] });
const refresh = (page: Page) => page.getByRole("button", { name: uk["update.refresh"], exact: true });
const navigation = (page: Page) => page.getByRole("navigation");
/** The page asks the server again, as it does when a phone regains its network. */
const askAgain = (page: Page) => page.evaluate(() => window.dispatchEvent(new Event("online")));

/** A page of the first version, with data, left open. */
test.beforeEach(async ({ page }) => {
  server.reset();
  await page.goto(server.origin);
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  await expect(navigation(page)).toBeVisible();
  // Three refused sockets, then the page polls over HTTP.
  await page.waitForRequest((request) => request.url().includes("/api/status"));
});

async function meetRelease(page: Page) {
  server.release();
  await expect(async () => {
    await askAgain(page);
    await expect(updateScreen(page)).toBeVisible({ timeout: 500 });
  }).toPass();
}

test("an open page gives way to the update screen, and refreshing opens the new version", async ({ page }) => {
  await meetRelease(page);
  await expect(navigation(page)).toHaveCount(0);
  await expect(page.getByText(uk["app.offline"])).toHaveCount(0);
  await refresh(page).click();
  await expect(navigation(page)).toBeVisible();
  await expect(updateScreen(page)).toHaveCount(0);
  expect(server.isLatest(await entry(page))).toBe(true);
});

test("a failed download is reported and can be repeated", async ({ page }) => {
  await meetRelease(page);
  server.files = "refused";
  await refresh(page).click();
  await expect(page.getByText(uk["update.failed"])).toBeVisible();
  server.files = "answered";
  await refresh(page).click();
  await expect(navigation(page)).toBeVisible();
  expect(server.isLatest(await entry(page))).toBe(true);
});

test("a page opened after a release is the new version at once", async ({ page }) => {
  server.release();
  await page.goto(server.origin);
  await expect(navigation(page)).toBeVisible();
  expect(server.isLatest(await entry(page))).toBe(true);
  await expect(updateScreen(page)).toHaveCount(0);
});
