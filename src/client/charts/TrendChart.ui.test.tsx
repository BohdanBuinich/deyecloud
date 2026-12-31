import { cleanup, fireEvent, render, screen } from "@testing-library/preact";
import { afterEach, describe, expect, it } from "vitest";
import { trendTimeline } from "../domain/trends";
import { TrendChart } from "./TrendChart";

afterEach(cleanup);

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

    render(
      <TrendChart
        name="Температура"
        unit="°C"
        timeWindow={timeWindow}
        now={timeWindow.to}
        traces={[{ points }]}
        fmt={String}
        days={1}
        interval="15 хв"
      />,
    );
    const slider = screen.getByRole("slider");
    expect(slider.getAttribute("aria-valuenow")).toBe("4");
    expect(slider.querySelectorAll(".trend-gap")).toHaveLength(1);
    expect(slider.querySelectorAll(".trend-point")).toHaveLength(1);

    fireEvent.keyDown(slider, { key: "ArrowLeft" });
    fireEvent.keyDown(slider, { key: "ArrowLeft" });
    expect(slider.getAttribute("aria-valuetext")).toContain("Немає вимірювання");
    expect(slider.querySelector(".cursor circle")).toBeNull();
  });

  it("keeps the selected time and determines the voltage badge from every phase", () => {
    const from = 1_800_000_000;
    const point = (i: number, value: number) => ({ t: from + i * 900, avg: value, min: value, max: value });
    const timeWindow = { from, to: from + 1800, bucketSeconds: 900 };
    const traces = [
      { phase: "L1" as const, points: [point(0, 0), point(1, 0)] },
      { phase: "L2" as const, points: [point(0, 230), point(1, 0), point(2, 230)] },
      { phase: "L3" as const, points: [point(0, 230), point(1, 0)] },
    ];
    const props = {
      name: "Мережа",
      unit: "В",
      timeWindow,
      now: timeWindow.to,
      fmt: String,
      days: 1,
      offBelow: 150,
      interval: "15 хв",
    };
    const { rerender } = render(<TrendChart {...props} traces={traces} />);
    const slider = screen.getByRole("slider");
    fireEvent.keyDown(slider, { key: "Home" });
    rerender(<TrendChart {...props} traces={traces.map((trace) => ({ ...trace, hidden: trace.phase !== "L1" }))} />);

    expect(slider.getAttribute("aria-valuenow")).toBe("0");
    expect(slider.getAttribute("aria-valuetext")).toContain("L1: 0 В");
    expect(screen.queryByText(/Усі середні нижчі/)).toBeNull();
    fireEvent.keyDown(slider, { key: "ArrowUp" });
    expect(screen.getByText("Усі середні нижчі за 150 В")).toBeTruthy();
    expect(slider.getAttribute("aria-valuetext")).toContain("Усі середні нижчі за 150 В");
  });
});
