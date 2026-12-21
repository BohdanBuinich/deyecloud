import { fireEvent, render, screen } from "@testing-library/preact";
import { describe, expect, it } from "vitest";
import { trendTimeline } from "../domain/trends";
import { TrendChart } from "./TrendChart";

describe("TrendChart gaps", () => {
  it("keeps missing intervals on the time axis and identifies them during keyboard scrubbing", () => {
    const from = 1_800_000_000;
    const timeWindow = { from, to: from + 3600, bucketSeconds: 900 };
    const points = [
      { t: from, avg: 0, min: 0, max: 0 },
      { t: from + 2700, avg: 38, min: 38, max: 38 },
      { t: from + 3600, avg: 39, min: 39, max: 39 },
    ];
    expect(trendTimeline(timeWindow, [points]).map(({ values }) => values[0])).toEqual([0, null, null, 38, 39]);

    render(<TrendChart name="Температура" unit="°C" timeWindow={timeWindow} traces={[{ points }]} fmt={String} days={1} interval="15 хв" />);
    const slider = screen.getByRole("slider");
    expect(slider.getAttribute("aria-valuenow")).toBe("4");
    expect(slider.querySelectorAll(".trend-gap")).toHaveLength(1);
    expect(slider.querySelectorAll(".trend-point")).toHaveLength(1);

    fireEvent.keyDown(slider, { key: "ArrowLeft" });
    fireEvent.keyDown(slider, { key: "ArrowLeft" });
    expect(slider.getAttribute("aria-valuetext")).toContain("Немає вимірювання");
    expect(slider.querySelector(".cursor circle")).toBeNull();
  });
});
