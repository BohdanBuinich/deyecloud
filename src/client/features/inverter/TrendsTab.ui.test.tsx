import { fireEvent, render, screen } from "@testing-library/preact";
import { expect, it, vi } from "vitest";
import type { TrendSeries } from "../../../shared/contract";
import { getDeviceHistory } from "../../api/endpoints";
import { readRoute, route, type InverterPlace } from "../../app/route";
import { TrendsTab } from "./TrendsTab";

vi.mock("../../api/endpoints", () => ({ getDeviceHistory: vi.fn<typeof getDeviceHistory>() }));

const now = 1_800_002_700;
/** The choices live in the address, which the screen hands to the tab. */
function Trends() {
  const { metric, days, phases } = route.value as Extract<InverterPlace, { section: "trends" }>;
  return <TrendsTab sn="TEST" now={now} metric={metric} days={days} phases={phases} />;
}

it("requests all three phases and lets the operator independently toggle their traces", async () => {
  const from = now - 2700;
  const point = (i: number, value: number) => ({ t: from + i * 900, avg: value, min: value, max: value });
  const series = (...points: TrendSeries["points"]): TrendSeries => ({ unit: "V", points });
  vi.mocked(getDeviceHistory).mockResolvedValue({
    sn: "TEST",
    days: 1,
    from,
    to: from + 2700,
    bucketSeconds: 900,
    series: {
      GridVoltageL1: series(point(0, 230), point(1, 231), point(3, 0)),
      GridVoltageL2: series({ ...point(0, 107.5), min: 0, max: 215, minOn: 215 }, point(1, 226), point(2, 227)),
      GridVoltageL3: series(point(0, 233), point(1, 272), point(3, 0)),
    },
  });

  route.value = readRoute("/inverter/trends");
  render(<Trends />);
  fireEvent.click(screen.getByRole("button", { name: "Мережа" }));
  expect(location.pathname).toBe("/inverter/trends/grid");
  const chart = await screen.findByRole("slider");
  expect(getDeviceHistory).toHaveBeenCalledWith(
    "TEST",
    1,
    expect.arrayContaining(["GridVoltageL1", "GridVoltageL2", "GridVoltageL3"]),
  );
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
  expect(location.pathname).toBe("/inverter/trends/grid/1/L1-L3");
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
});
