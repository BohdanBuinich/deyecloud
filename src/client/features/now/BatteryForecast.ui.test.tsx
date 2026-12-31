import { cleanup, render, screen } from "@testing-library/preact";
import { afterEach, describe, expect, it } from "vitest";
import type { Forecast } from "../../../shared/contract";
import { nowState } from "../../domain/now";
import { BatteryForecast } from "./BatteryForecast";

const now = Date.parse("2026-12-20T21:30:00Z") / 1000; // 23:30 in Kyiv
const beforeClockChange = Date.parse("2026-10-25T00:00:00Z") / 1000; // First 03:00 in Kyiv
const HOUR = 3600;
const status = { ...nowState(null, now), kind: "live", soc: 60 } as const;
const show = (gridOn: boolean | null, forecast: Partial<Forecast>, at = now) =>
  render(<BatteryForecast now={at} status={{ ...status, gridOn, forecast: { ...status.forecast, ...forecast } }} />);

afterEach(cleanup);

describe("BatteryForecast", () => {
  it("off mains, gives the hours left when the end is far", () => {
    show(false, { empty: { cutoffSoc: 10, from: now + 15.2 * HOUR, to: now + 19.4 * HOUR } });
    expect(screen.getByText(/15–19 год/)).toBeTruthy();
    expect(screen.getByText("до 10% заряду")).toBeTruthy();
  });

  it("counts down between the station's readings", () => {
    show(false, { empty: { cutoffSoc: 10, from: now + 20 * HOUR, to: now + 24 * HOUR } }, now + 2 * HOUR);
    expect(screen.getByText(/18–22 год/)).toBeTruthy();
  });

  it("gives clock times when the end is near, with their day beside the label", () => {
    show(false, { empty: { cutoffSoc: 10, from: now + 2 * HOUR, to: now + 3 * HOUR } });
    expect(screen.getByText(/^≈\s01:30–02:30$/)).toBeTruthy();
    expect(screen.getByRole("term").textContent).toBe("Вистачить до 21 груд");
  });

  it("dates both ends of a range that crosses midnight", () => {
    show(false, { empty: { cutoffSoc: 10, from: now + 0.25 * HOUR, to: now + HOUR } });
    expect(screen.getByRole("term").textContent).toBe("Вистачить до 20–21 груд");
    expect(screen.getByText(/^≈\s23:45–00:30$/)).toBeTruthy();
  });

  it("uses elapsed time when the station clock moves back during an outage forecast", () => {
    show(
      false,
      { empty: { cutoffSoc: 10, from: beforeClockChange + 0.75 * HOUR, to: beforeClockChange + (4 / 3) * HOUR } },
      beforeClockChange,
    );
    expect(screen.getByRole("term").textContent).toBe("Вистачить ще");
    expect(screen.getByText(/^≈\s45\sхв – 1\sгод\s20\sхв$/)).toBeTruthy();
  });

  it("uses elapsed time for a charge that finishes after the clock moves back", () => {
    show(true, { full: beforeClockChange + 1.5 * HOUR }, beforeClockChange);
    expect(screen.getByRole("term").textContent).toBe("Повний заряд через");
    expect(screen.getByText(/^≈\s1\sгод\s30\sхв$/)).toBeTruthy();
  });

  it("gives the time left to the minute only while it is short", () => {
    show(false, { empty: { cutoffSoc: 10, from: now + 1.4 * HOUR, to: now + 5.7 * HOUR } });
    expect(screen.getByText(/^ще 1\sгод\s24\sхв – 6\sгод · до 10%$/)).toBeTruthy();
  });

  it("never gives a time already past", () => {
    show(false, { empty: { cutoffSoc: 10, from: now, to: now + HOUR } }, now + 0.5 * HOUR);
    expect(screen.getByText(/^≈\s00:00–00:30$/)).toBeTruthy();
  });

  it("past four days says only longer than", () => {
    show(false, { empty: { cutoffSoc: 10, from: now + 80 * HOUR, to: now + 120 * HOUR } });
    expect(screen.getByText(/^понад/)).toBeTruthy();
  });

  it("past four days for sure, says only that", () => {
    show(false, { empty: { cutoffSoc: 10, from: now + 200 * HOUR, to: now + 300 * HOUR } });
    expect(screen.getByText(/^понад 4 д$/)).toBeTruthy();
  });

  it("words the time the battery is full as a time, not as a duration", () => {
    show(true, { full: now + 0.2 * HOUR });
    expect(screen.getByRole("term").textContent).toBe("Повний заряд о");
    expect(screen.getByText(/^≈\s23:42$/)).toBeTruthy();
  });

  it("a charge slower than usual is full now, not in the past", () => {
    show(true, { full: now }, now + 0.5 * HOUR);
    expect(screen.getByText(/00:00/)).toBeTruthy();
  });

  it("without an answer says so", () => {
    show(false, {});
    expect(screen.getByText("Оцінка часу роботи недоступна.")).toBeTruthy();
  });

  it("includes the date when the battery will finish charging after midnight", () => {
    show(true, { full: now + 1.5 * HOUR, reserveHours: 14 });
    expect(screen.getByRole("term").textContent).toBe("Повний заряд 21 груд о");
    expect(screen.getByText(/01:00/)).toBeTruthy();
    expect(screen.getByText(/^Резерв: .*14\sгод$/)).toBeTruthy();
  });

  it("on mains with a full battery, gives the reserve at the building's usual use", () => {
    show(true, { reserveHours: 17.5 });
    expect(screen.getByText("за звичного споживання")).toBeTruthy();
  });

  it("gives a long reserve in whole hours, a short one to the minute", () => {
    show(true, { reserveHours: 17.48 });
    expect(screen.getByText(/^≈\s17\sгод$/)).toBeTruthy();
    cleanup();
    show(true, { reserveHours: 1.5 });
    expect(screen.getByText(/^≈\s1\sгод\s30\sхв$/)).toBeTruthy();
  });

  it.each([
    [17.9, /≈.*–/],
    [18.2, /15–18 год/],
    [95.9, /15–96 год/],
    [96.2, /^понад 15 год$/],
  ])("an end %f h away", (hours, text) => {
    show(false, { empty: { cutoffSoc: 10, from: now + 15 * HOUR, to: now + hours * HOUR } });
    expect(screen.getByText(text)).toBeTruthy();
  });

  it("shows measured discharge while the grid state is unknown", () => {
    render(<BatteryForecast now={now} status={{ ...status, gridOn: null, battW: 800 }} />);
    expect(screen.getByText(/0,8\s+кВт/)).toBeTruthy();
  });
});
