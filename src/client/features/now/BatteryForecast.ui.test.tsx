import { render, screen } from "@testing-library/preact";
import { describe, expect, it } from "vitest";
import { nowState } from "../../domain/now";
import { BatteryForecast } from "./BatteryForecast";

const now = Date.parse("2026-12-20T21:30:00Z") / 1000;
const status = { ...nowState(null, now), kind: "live", soc: 60 } as const;

describe("BatteryForecast", () => {
  it("includes the date when the battery will finish charging after midnight", () => {
    render(<BatteryForecast now={now} status={{ ...status, gridOn: true, forecast: { full: { hours: 1.5, at: now + 5400 } } }} />);
    expect(screen.getByText("Повний заряд о")).toBeTruthy();
    expect(screen.getByText(/01:00/)).toBeTruthy();
    expect(screen.getByText("21 грудня")).toBeTruthy();
  });

  it("shows measured discharge while the grid state is unknown", () => {
    render(<BatteryForecast now={now} status={{ ...status, gridOn: null, battW: 800 }} />);
    expect(screen.getByText(/0,8\s+кВт/)).toBeTruthy();
  });
});
