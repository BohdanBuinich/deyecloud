import { describe, expect, it } from "vitest";
import { addressOf, readRoute, type Route } from "./route";

describe("addresses", () => {
  it.each<[string, Route]>([
    ["/", { tab: "now" }],
    ["/history", { tab: "history", period: "day", date: null }],
    ["/history/year", { tab: "history", period: "year", date: null }],
    ["/history/day/2026-12-19", { tab: "history", period: "day", date: "2026-12-19" }],
    ["/history/month/2026-12-19", { tab: "history", period: "month", date: "2026-12-19" }],
    ["/inverter", { tab: "inverter", section: "overview" }],
    ["/inverter/battery", { tab: "inverter", section: "battery" }],
    ["/inverter/trends", { tab: "inverter", section: "trends", metric: "charge", days: 1 }],
    [
      "/inverter/trends/grid",
      { tab: "inverter", section: "trends", metric: "grid", days: 1, phases: ["L1", "L2", "L3"] },
    ],
    [
      "/inverter/trends/grid/1/L1-L3",
      { tab: "inverter", section: "trends", metric: "grid", days: 1, phases: ["L1", "L3"] },
    ],
    ["/inverter/trends/grid/7/none", { tab: "inverter", section: "trends", metric: "grid", days: 7, phases: [] }],
    ["/inverter/trends/charge/7", { tab: "inverter", section: "trends", metric: "charge", days: 7 }],
    ["/inverter/log", { tab: "inverter", section: "log", filter: "all" }],
    ["/inverter/log/alerts", { tab: "inverter", section: "log", filter: "alerts" }],
  ])("%s is read and written the same", (address, route) => {
    expect(readRoute(address)).toEqual(route);
    expect(addressOf(route)).toBe(address);
  });

  it.each([
    ["/nowhere", "/"],
    ["/history/", "/history"],
    ["/history/week", "/history"],
    ["/history/day", "/history"],
    ["/history/month/2026-02-30", "/history/month"],
    ["/inverter/overview", "/inverter"],
    ["/inverter/solar", "/inverter"],
    ["/inverter/trends/wind/8", "/inverter/trends"],
    ["/inverter/trends/charge/7/L1", "/inverter/trends/charge/7"],
    ["/inverter/trends/grid/1/L9", "/inverter/trends/grid"],
    ["/inverter/battery/alerts", "/inverter/battery"],
  ])("%s opens %s", (address, opened) => {
    expect(addressOf(readRoute(address))).toBe(opened);
  });
});
