/* Every screen, in both themes, against the rules of axe. */
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { signIn } from "./support/page";

async function expectAccessible(page: Page, addresses: string[]) {
  for (const [address, colorScheme] of addresses.flatMap((to) => [[to, "light"] as const, [to, "dark"] as const])) {
    await page.emulateMedia({ reducedMotion: "reduce", colorScheme });
    await page.goto(address);
    await expect(page.locator("main .card, main .hero, main .pin").first()).toBeVisible();
    await expect(page.locator("main [role=progressbar], main .placeholder")).toHaveCount(0);
    for (const table of await page.locator(".data-table summary").all()) await table.click();
    // Zoom is the operator's choice, in the settings menu.
    const { violations } = await new AxeBuilder({ page }).disableRules("meta-viewport").analyze();
    const found = violations.map(({ id, nodes }) => `${id}: ${nodes.map(({ target }) => target.join(" ")).join(", ")}`);
    expect(found, `${address} in ${colorScheme} mode`).toEqual([]);
  }
}

test("the public screens are accessible", async ({ page }) => {
  await expectAccessible(page, ["/", "/history", "/history/month", "/history/year", "/inverter"]);
});

test("the operator's screens are accessible", async ({ page }) => {
  await signIn(page);
  await expectAccessible(
    page,
    ["", "/phases", "/battery", "/trends/grid", "/log"].map((section) => `/inverter${section}`),
  );
});
