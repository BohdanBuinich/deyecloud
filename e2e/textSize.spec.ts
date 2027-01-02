/* Zoom is off unless the operator allows it, so the phone's text size is how the page is
   enlarged: at twice the size nothing may reach past the screen. */
import { expect, test, type Page } from "@playwright/test";
import { signIn } from "./support/page";

async function expectToFit(page: Page, address: string) {
  await page.goto(address);
  await page.addStyleTag({ content: "html { font-size: 200% !important }" });
  await expect(page.locator("main .card, main .tile, main .hero").first()).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth), { message: address })
    .toBeLessThanOrEqual(0);
}

test.use({ bypassCSP: true });

test("the public screens fit with text of twice the size", async ({ page }) => {
  for (const address of ["/", "/history", "/history/month", "/history/year"]) await expectToFit(page, address);
});

test("the operator's screens fit with text of twice the size", async ({ page }) => {
  await signIn(page);
  for (const section of ["", "/phases", "/battery", "/trends/grid", "/log"])
    await expectToFit(page, `/inverter${section}`);
});
