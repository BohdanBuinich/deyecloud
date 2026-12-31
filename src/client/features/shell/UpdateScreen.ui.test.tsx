import { fireEvent, render, screen } from "@testing-library/preact";
import { expect, it, vi } from "vitest";
import { openLatest } from "../../app/version";
import { UpdateScreen } from "./UpdateScreen";

vi.mock("../../app/version", () => ({ openLatest: vi.fn<typeof openLatest>() }));

it("offers one button, which waits for the download and can be pressed again after a failure", async () => {
  let fail = (_: Error) => {};
  vi.mocked(openLatest).mockImplementation(
    () =>
      new Promise((_, reject) => {
        fail = reject;
      }),
  );
  render(<UpdateScreen />);
  expect(document.activeElement).toBe(screen.getByRole("heading"));
  const button = screen.getByRole("button");
  fireEvent.click(button);
  await vi.waitFor(() => expect(button.getAttribute("aria-disabled")).toBe("true"));
  fireEvent.click(button);
  expect(openLatest).toHaveBeenCalledTimes(1);
  fail(new Error("offline"));
  await vi.waitFor(() => expect(button.getAttribute("aria-disabled")).toBe("false"));
  expect(screen.getByRole("status").textContent).not.toBe("");
  fireEvent.click(button);
  expect(openLatest).toHaveBeenCalledTimes(2);
});
