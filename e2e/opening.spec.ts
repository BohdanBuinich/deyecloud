/* What is on screen while the app opens and changes, recorded frame by frame on the built
   app: nothing may flash, and nothing may move once drawn. */
import { expect, test, type Page } from "@playwright/test";
import { PREVIEW_URL } from "../playwright.config";
import { uk } from "../src/client/i18n/messages.uk";
import { shellCatalog } from "../src/shared/locales/shell";

interface Frame { at: number; splash: boolean; title: string; placeholders: number; cards: number }
declare global { interface Window { recorded: Frame[]; shift: number } }

/** Records every distinct frame. A placeholder counts once it can be seen. */
function record() {
  window.recorded = [];
  window.shift = 0;
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries() as (PerformanceEntry & { value: number })[]) window.shift += entry.value;
  }).observe({ type: "layout-shift", buffered: true });
  let last = "";
  const look = () => {
    const seen = {
      splash: !!document.getElementById("splash"),
      title: document.querySelector(".hero-title")?.textContent ?? "",
      placeholders: [...document.querySelectorAll(".placeholder")].filter((p) => Number(getComputedStyle(p).opacity) > 0.05).length,
      cards: document.querySelectorAll("main .card, main .hero").length,
    };
    if (JSON.stringify(seen) !== last && document.querySelector("main")) {
      last = JSON.stringify(seen);
      window.recorded.push({ at: performance.now(), ...seen });
    }
    requestAnimationFrame(look);
  };
  requestAnimationFrame(look);
}

const frames = (page: Page) => page.evaluate(() => window.recorded);
const shift = (page: Page) => page.evaluate(() => window.shift);
const liveTitle = (page: Page) => page.locator(".hero-title", { hasText: new RegExp(`^(${uk["now.gridOn"]}|${uk["now.gridOff"]})$`) });
const splash = (page: Page) => page.locator("#splash");

/** Opens the main page once, so that this device has saved data. */
async function visit(page: Page) {
  await page.goto(PREVIEW_URL);
  await expect(liveTitle(page)).toBeVisible();
  await expect(splash(page)).toHaveCount(0);
}

/** Makes the saved reading as old as after so many hours away. */
const age = (page: Page, hours: number) => page.addInitScript((seconds) => {
  const saved = JSON.parse(localStorage.getItem("deye:station") ?? "null") as { status: { reading: { observedAt: number } } } | null;
  if (!saved) return;
  saved.status.reading.observedAt -= seconds;
  localStorage.setItem("deye:station", JSON.stringify(saved));
}, hours * 3600);

test("the first visit goes from the splash straight to the data", async ({ page }) => {
  await page.addInitScript(record);
  await visit(page);
  const after = (await frames(page)).filter((frame) => !frame.splash);
  expect(after.length).toBeGreaterThan(0);
  expect(after.every((frame) => frame.placeholders === 0 && frame.title !== "")).toBe(true);
  expect(await shift(page)).toBeLessThan(0.1);
});

test("a returning page has its saved data under the splash from the first frame", async ({ page }) => {
  await visit(page);
  await page.addInitScript(record);
  await page.reload();
  await expect(splash(page)).toHaveCount(0);
  const seen = await frames(page);
  expect(new Set(seen.map((frame) => frame.title)).size).toBe(1);
  expect(seen.every((frame) => frame.placeholders === 0)).toBe(true);
});

test("after hours away and a slow answer, the last data is dated and never called offline", async ({ page }) => {
  await visit(page);
  await age(page, 5);
  await page.addInitScript(record);
  let answer = () => {};
  const held = new Promise<void>((resolve) => { answer = resolve; });
  await page.routeWebSocket(/\/api\/live/, async (ws) => { await held; ws.connectToServer(); });
  // The page asks over HTTP when the socket stays silent.
  await page.route("**/api/status**", async (route) => { await held; await route.continue(); });
  await page.reload();
  await expect(splash(page)).toHaveCount(0);
  await expect(page.locator(".hero-title")).toHaveText(new RegExp(`${uk["now.wasOn"]}|${uk["now.wasOff"]}`));
  answer();
  await expect(liveTitle(page)).toBeVisible();
  const titles = (await frames(page)).map((frame) => frame.title);
  expect(titles).not.toContain(uk["now.offline"]);
  expect(await shift(page)).toBeLessThan(0.1);
});

// iOS does not redraw a line whose drawing ends at once, so a shortened animation is not enough.
test("with reduced motion the splash is drawn whole and still", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.route("**/static/*.js", () => {}); // the splash stays
  await page.goto(PREVIEW_URL, { waitUntil: "commit" });
  await expect(splash(page)).toBeVisible();
  await expect(page.locator(".splash-charge")).toBeHidden();
  const drawing = () => splash(page).evaluate((el) => ({
    moving: el.getAnimations({ subtree: true }).length,
    undrawn: [...el.querySelectorAll("path")].filter((path) => parseFloat(getComputedStyle(path).strokeDashoffset) !== 0).length,
  }));
  expect(await drawing()).toEqual({ moving: 0, undrawn: 0 });
});

test("other pages open without the splash", async ({ page }) => {
  await page.addInitScript(record);
  await page.goto(`${PREVIEW_URL}/history`);
  await expect(page.locator(".history-content .card").first()).toBeVisible();
  expect((await frames(page)).every((frame) => !frame.splash)).toBe(true);
});

test("History keeps its content while another period loads, and opens a seen one at once", async ({ page }) => {
  await page.goto(`${PREVIEW_URL}/history`);
  const period = (id: "day" | "month" | "year") => page.getByRole("button", { name: uk[`period.${id}`], exact: true });
  const content = page.locator(".history-content");
  await expect(content).toHaveAttribute("aria-busy", "false");
  await page.evaluate(record);
  await period("month").click();
  await expect(page.getByText(uk["period.longestOutages"])).toBeVisible();
  await page.route("**/api/history?range=year**", async (route) => { await new Promise((resolve) => setTimeout(resolve, 900)); await route.continue(); });
  await period("year").click();
  await expect(content).toHaveAttribute("data-outgoing", "true");
  await expect(page.getByText(uk["period.longestOutages"])).toBeVisible();
  await expect(page.getByText(uk["period.monthsWithOutages"])).toBeVisible();
  await page.route("**/api/history?range=month**", () => {}); // never answers
  await period("month").click();
  await expect(page.getByText(uk["period.longestOutages"])).toBeVisible();
  await expect(content).toHaveAttribute("data-outgoing", "false");
  expect((await frames(page)).every((frame) => frame.placeholders === 0 && frame.cards > 0)).toBe(true);
});

for (const [device, width] of [["a phone", 390], ["a desktop", 1280]] as const) {
  test(`a slow first load of History shows shapes in the places of the content, on ${device}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`${PREVIEW_URL}/history`);
    const cards = page.locator(".history-content > .card");
    const columns = () => cards.evaluateAll((all) => all.map((card) => { const { left, width: across } = card.getBoundingClientRect(); return [Math.round(left), Math.round(across)]; }));
    let answer = () => {};
    const held = new Promise<void>((resolve) => { answer = resolve; });
    await page.route("**/api/history?range=month**", async (route) => { await held; await route.continue(); });
    // The first period this page shows: today never comes, and the month is slow.
    await page.routeWebSocket(/\/api\/live/, () => {});
    await page.route("**/api/history?range=day**", () => {});
    await page.evaluate(() => { localStorage.removeItem("deye:station"); });
    await page.reload();
    await page.getByRole("button", { name: uk["period.month"], exact: true }).click();
    await expect(page.locator(".placeholder .bone").first()).toBeVisible();
    const before = await columns();
    answer();
    await expect(page.locator(".placeholder")).toHaveCount(0);
    expect(await columns()).toEqual(before);
  });
}

test("a page whose app files do not load says so and offers another try", async ({ page }) => {
  await page.route("**/static/*.js", (route) => route.fulfill({ status: 404 }));
  for (const path of ["/", "/history"]) {
    await page.goto(PREVIEW_URL + path);
    await expect(page.getByRole("heading", { name: shellCatalog.uk.notOpened.title })).toBeVisible();
    await expect(splash(page)).toHaveCount(0);
  }
  await page.unroute("**/static/*.js");
  await page.getByRole("link", { name: shellCatalog.uk.notOpened.retry }).click();
  await expect(page.locator(".history-content")).toBeVisible();
  await expect(page.locator("#not-opened")).toBeHidden();
});
