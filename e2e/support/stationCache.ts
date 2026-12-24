import type { Page } from "@playwright/test";

export async function ageSavedReading(page: Page, seconds: number) {
  await page.addInitScript((age) => {
    const saved = JSON.parse(localStorage.getItem("deye:station") ?? "null") as {
      status: { reading: { observedAt: number } | null };
    } | null;
    if (!saved?.status.reading) return;
    saved.status.reading.observedAt -= age;
    localStorage.setItem("deye:station", JSON.stringify(saved));
  }, seconds);
}
