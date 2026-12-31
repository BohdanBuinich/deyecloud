import { expect, test, type Page } from "@playwright/test";
import { uk } from "../src/client/i18n/messages.uk";
import { liveTitle } from "./support/page";

const scale = (page: Page) => page.evaluate(() => visualViewport!.scale);

/** Two fingers moving apart (`factor` over 1) or together. Chrome's own pinch command does nothing on Linux. */
async function pinch(page: Page, factor = 2) {
  const cdp = await page.context().newCDPSession(page);
  const fingers = (apart: number) => [
    { id: 0, x: 200, y: 400 - apart },
    { id: 1, x: 200, y: 400 + apart },
  ];
  const start = factor > 1 ? 60 : 200,
    steps = 10;
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: fingers(start) });
  for (let step = 1; step <= steps; step++) {
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: fingers(start * (1 + ((factor - 1) * step) / steps)),
    });
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}

/** By script, as a zoomed page has moved its buttons. */
async function toggleZoom(page: Page) {
  const menu = page.locator("[aria-haspopup=menu]");
  await menu.evaluate((button: HTMLElement) => button.click());
  await page.getByRole("menuitemcheckbox", { name: uk["app.pinchZoom"] }).evaluate((item: HTMLElement) => item.click());
  await menu.evaluate((button: HTMLElement) => button.click());
}

test("the page zooms only once the menu allows it, and can still be pinched back when it no longer does", async ({
  page,
}) => {
  await page.goto("/");
  await expect(liveTitle(page)).toBeVisible();
  await pinch(page);
  await page.touchscreen.tap(200, 300);
  await page.touchscreen.tap(200, 300);
  expect(await scale(page)).toBe(1);

  await toggleZoom(page);
  await pinch(page);
  expect(await scale(page)).toBeGreaterThan(1.5);

  await toggleZoom(page);
  await expect
    .poll(async () => {
      await pinch(page, 0.3);
      return scale(page);
    })
    .toBe(1);
  await pinch(page);
  expect(await scale(page)).toBe(1);
});
