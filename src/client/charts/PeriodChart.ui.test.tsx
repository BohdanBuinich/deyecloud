import { render, screen } from "@testing-library/preact";
import { describe, expect, it } from "vitest";
import type { PeriodItem } from "../domain/period";
import { PeriodChart } from "./PeriodChart";

const item = (start: string, label: string, outMin: number): PeriodItem => ({
  start,
  label,
  energy: { grid: 15, batt: 7 },
  outMin,
  current: false,
  whole: true,
});

describe("PeriodChart", () => {
  it("never shows a few minutes without power as none, and leads each day to its own page", () => {
    const { container } = render(
      <PeriodChart
        kind="month"
        items={[item("2026-12-01", "1 грудня", 90), item("2026-12-02", "2 грудня", 2)]}
        placeOf={({ start }) => ({ tab: "history", period: "day", date: start })}
      />,
    );
    const text = (selector: string) => container.querySelector(selector)?.textContent?.replaceAll("\u00a0", " ");
    expect(text(".readout .pill")).toBe("2 хв без світла");
    expect(screen.getByRole("slider").getAttribute("aria-valuetext")).toMatch(/без світла 2\u00a0хв/);
    expect(text("tbody tr:last-child td:last-child")).toBe("2 хв");
    expect(text("tbody tr:first-child td:last-child")).toBe("1 год 30 хв");
    expect(text("tbody tr:first-child th")).toBe("1 грудня");
    expect(container.querySelector("tbody tr:first-child a")?.getAttribute("href")).toBe("/history/day/2026-12-01");
  });
});
