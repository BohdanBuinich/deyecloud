import { render, screen } from "@testing-library/preact";
import { expect, it } from "vitest";
import type { InverterModel, Reporting } from "../../domain/inverter";
import { InverterHeader } from "./InverterHeader";

const NOW = 1_766_400_000;
const model = { sn: "TEST", model: "Інвертор Deye", ratedW: 30_000, collectedAt: NOW - 7200 } as InverterModel;
const show = (state: Reporting) =>
  render(<InverterHeader model={model} state={state} waiting={false} now={NOW} onSettings={() => {}} />).container;

it("offers the settings and nothing else", () => {
  show("live");
  expect(screen.getAllByRole("button").map((button) => button.getAttribute("aria-label"))).toEqual(["Налаштування"]);
});

it("names the time of the readings only when they are old", () => {
  expect(show("live").querySelector(".device-status")?.textContent).toBe("На зв’язку");
  expect(show("offline").querySelector(".device-status")?.textContent).toMatch(/^Немає зв’язку · .*\d\d:\d\d$/);
});
