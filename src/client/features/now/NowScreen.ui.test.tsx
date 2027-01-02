import { act, fireEvent, render, screen } from "@testing-library/preact";
import { expect, it, vi } from "vitest";
import { NO_FORECAST, type Status } from "../../../shared/contract";
import { nowState } from "../../domain/now";
import type { Contact } from "../../live/link";
import { NowScreen } from "./NowScreen";

const NOW = Date.parse("2026-12-22T12:30:00Z") / 1000; // 14:30 in Kyiv
const status = (observedAt: number): Status => ({
  reading: { observedAt, soc: 60, battPower: 500, usePower: 900, gridPower: 0, gridV: 0 },
  grid: { on: false, since: null },
  forecast: NO_FORECAST,
  lowSoc: 20,
  alarms: { count: 0, fault: false },
  station: { name: null, address: null },
});
const twoDaysOld = status(NOW - 2 * 86_400 - 25 * 60);
const view = (contact: Contact, saved: Status | null = twoDaysOld, onRetry = () => Promise.resolve()) => (
  <NowScreen s={nowState(saved, NOW)} now={NOW} contact={contact} day={null} onRetry={onRetry} />
);
const title = () => screen.getAllByRole("heading", { level: 2 })[0].textContent;
const cards = (container: Element) => container.querySelectorAll(".hero, .card").length;

it("dates a reading of another day, whether it is being checked or known to be old", () => {
  const { container, rerender } = render(view("checking"));
  expect(title()).toBe("Світла не було");
  expect(container.querySelector(".hero-sub")!.textContent).toContain("20 груд, 14:05");
  rerender(view("ok"));
  expect(title()).toBe("Немає зв’язку");
  expect(container.querySelector(".hero-sub")!.textContent).toContain("20 груд, 14:05");
  expect(container.querySelector(".hero")!.textContent.match(/14:05/g)).toHaveLength(1);
});

it("keeps every card in its place when the check is over", () => {
  const { container, rerender } = render(view("checking"));
  const before = cards(container);
  for (const contact of ["ok", "lost"] as const) {
    rerender(view(contact));
    expect(cards(container)).toBe(before);
  }
});

it("shows a loading state only while something is loading, and names it once", () => {
  const { container, rerender } = render(view("checking", null));
  expect(screen.getAllByRole("progressbar")).toHaveLength(1);
  rerender(view("lost"));
  expect(container.querySelector(".placeholder")).toBeNull();
  rerender(view("ok"));
  expect(container.querySelector(".placeholder")).toBeNull();
});

it("shows that a retry is under way", async () => {
  let finish = () => {};
  const retry = vi.fn<() => Promise<void>>(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  render(view("lost", null, retry));
  const button = screen.getByRole("button");
  fireEvent.click(button);
  fireEvent.click(button);
  expect(retry).toHaveBeenCalledTimes(1);
  expect(button.getAttribute("aria-disabled")).toBe("true");
  await act(async () => finish());
  expect(button.getAttribute("aria-disabled")).toBe("false");
});

it("says a fault and a low charge inside the cards, and adds none", () => {
  const live = status(NOW - 60);
  const { container, rerender } = render(view("ok", live));
  const before = cards(container);
  rerender(view("ok", { ...live, reading: { ...live.reading!, soc: 12 }, alarms: { count: 1, fault: true } }));
  expect(cards(container)).toBe(before);
  expect(container.querySelector(".flow-caption")!.textContent).toContain("Несправність інвертора");
  expect(container.querySelector(".ring-label")!.textContent).toBe("12%низький");
  expect(screen.getByRole("alert").textContent).toContain("Заряд низький");
});
