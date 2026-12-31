import { fireEvent, render, screen } from "@testing-library/preact";
import { describe, expect, it, vi } from "vitest";
import { LogTab } from "./LogTab";

vi.mock("../../api/endpoints", () => ({ getEvents: () => new Promise(() => {}) }));

describe("LogTab", () => {
  it("shows a resolved alarm on the day it ended while grid events are still loading", () => {
    render(
      <LogTab
        now={Date.parse("2020-01-05T10:00:00Z") / 1000}
        alarmsKnown
        active={[]}
        ended={[
          {
            id: "f13",
            sev: "done",
            source: "deye",
            code: "F13",
            title: "Зміна режиму роботи",
            start: Date.parse("2020-01-02T21:55:00Z") / 1000,
            end: Date.parse("2020-01-02T22:05:00Z") / 1000,
          },
        ]}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Сповіщення" }));
    expect(screen.queryByRole("progressbar")).toBeNull();
    expect(screen.getByRole("heading", { name: "3 січня" })).toBeTruthy();
    expect(screen.getByText(/Завершено.*2 січня, 23:55/)).toBeTruthy();
  });
});
