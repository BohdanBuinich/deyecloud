import { createElement } from "preact";
import { renderToString as renderToStaticMarkup } from "preact-render-to-string";
import { expect, it } from "vitest";
import { dayModel } from "../../../shared/power";
import { DayTiles, OutageList } from "../../features/day/DaySummary";

it("does not report zero outages when the server knows no grid state", () => {
  const m = dayModel([{ ts: 0, use_power: 1000, grid_power: null, batt_power: null, soc: null }], [], [0], 3600, 3600);
  const props = { m, from: 0, to: 3600, now: 3600 };
  expect(renderToStaticMarkup(createElement(DayTiles, props))).toContain("Немає даних про мережу");
  expect(renderToStaticMarkup(createElement(OutageList, props))).toContain("Немає даних про відключення");
});
