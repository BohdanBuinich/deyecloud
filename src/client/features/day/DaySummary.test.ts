import { createElement } from "preact";
import { renderToString as renderToStaticMarkup } from "preact-render-to-string";
import { expect, it } from "vitest";
import { dayModel } from "../../domain/day";
import { DayTiles, OutageList } from "./DaySummary";

it("does not report zero outages when the server knows no grid state", () => {
  const points = [{ ts: 0, use_power: 1000, grid_power: null, batt_power: null, soc: null, grid_v: null }];
  const props = { day: dayModel({ points, grid: [] }, { starts: [0], hours: [0], end: 3600 }, 3600), now: 3600 };
  expect(renderToStaticMarkup(createElement(DayTiles, props))).toContain("Немає даних про мережу");
  expect(renderToStaticMarkup(createElement(OutageList, props))).toContain("Немає даних про відключення");
});
