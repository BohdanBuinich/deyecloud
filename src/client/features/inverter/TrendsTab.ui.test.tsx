import { fireEvent, render, screen, waitFor } from "@testing-library/preact";
import { expect, it, vi } from "vitest";
import { getDeviceHistory } from "../../api/endpoints";
import type { TrendSeries } from "../../../shared/contract";
import { TrendsTab } from "./TrendsTab";

vi.mock("../../api/endpoints", () => ({ getDeviceHistory: vi.fn<typeof getDeviceHistory>() }));

it("requests all three phases and lets the operator independently toggle their traces", async () => {
  const from = 1_800_000_000;
  const point = (i: number, value: number) => ({ t: from + i * 900, avg: value, min: value, max: value });
  const series = (...points: TrendSeries["points"]): TrendSeries => ({ unit: "V", points });
  vi.mocked(getDeviceHistory).mockResolvedValue({
    sn: "TEST", days: 1, from, to: from + 2700, bucketSeconds: 900,
    series: {
      GridVoltageL1: series(point(0, 230), point(1, 231), point(3, 0)),
      GridVoltageL2: series({ ...point(0, 107.5), min: 0, max: 215, minOn: 215 }, point(1, 226), point(2, 227)),
      GridVoltageL3: series(point(0, 233), point(1, 272), point(3, 0)),
    },
  });

  const { rerender } = render(<TrendsTab sn="TEST" now={from + 2700} />);
  fireEvent.click(screen.getByRole("button", { name: "Мережа" }));
  const chart = await screen.findByRole("slider");
  expect(getDeviceHistory).toHaveBeenCalledWith("TEST", 1, expect.arrayContaining(["GridVoltageL1", "GridVoltageL2", "GridVoltageL3"]));
  expect(chart.querySelectorAll(".trend-line")).toHaveLength(3);
  expect(chart.querySelectorAll(".trend-gap")).toHaveLength(0);
  expect(chart.getAttribute("aria-valuetext")).toContain("L2: Немає вимірювання");
  const minimumTile = screen.getByText("Мін. напруга фаз під час живлення").parentElement!;
  expect(minimumTile.querySelector(".value")?.textContent).toBe("215,0\u00a0В");
  expect(minimumTile.querySelector(".kv-detail [data-phase='L2']")?.textContent).toBe("L2");
  expect(minimumTile.querySelector(".kv-interval")?.textContent).toMatch(/^\d\d:\d\d–\d\d:\d\d$/);

  const l2 = screen.getByRole("button", { name: "L2" });
  fireEvent.click(l2);
  expect(l2.getAttribute("aria-pressed")).toBe("false");
  expect(chart.querySelector('[data-phase="L2"] .trend-line')).toBeNull();
  expect(chart.querySelectorAll(".trend-gap")).toHaveLength(1);
  expect(chart.getAttribute("aria-valuetext")).not.toContain("L2:");

  fireEvent.click(screen.getByRole("button", { name: "L3" }));
  expect(chart.textContent).toContain("272");
  fireEvent.click(screen.getByRole("button", { name: "L1" }));
  expect(screen.queryByRole("slider")).toBeNull();
  fireEvent.click(l2);
  expect(screen.getByRole("slider").querySelectorAll(".trend-line")).toHaveLength(1);
  expect(getDeviceHistory).toHaveBeenCalledTimes(1);

  rerender(<TrendsTab sn="TEST" now={from + 2700} refreshVersion={1} />);
  await waitFor(() => expect(getDeviceHistory).toHaveBeenCalledTimes(2));
  expect(screen.getByRole("button", { name: "L1" }).getAttribute("aria-pressed")).toBe("false");
  expect(screen.getByRole("slider").querySelectorAll(".trend-line")).toHaveLength(1);
});
