import { fireEvent, render, screen } from "@testing-library/preact";
import { expect, it, vi } from "vitest";
import { openLatest } from "../../app/version";
import { UpdateScreen } from "./UpdateScreen";

vi.mock("../../app/version", () => ({ openLatest: vi.fn<typeof openLatest>() }));

it("offers one button, which waits for the download and can be pressed again after a failure", async () => {
  let fail = (_: Error) => {};
  vi.mocked(openLatest).mockImplementation(() => new Promise((_, reject) => { fail = reject; }));
  render(<UpdateScreen />);
  const button = screen.getByRole<HTMLButtonElement>("button");
  fireEvent.click(button);
  await vi.waitFor(() => expect(button.disabled).toBe(true));
  fail(new Error("offline"));
  await vi.waitFor(() => expect(button.disabled).toBe(false));
  expect(screen.getByRole("status").textContent).not.toBe("");
  fireEvent.click(button);
  expect(openLatest).toHaveBeenCalledTimes(2);
});
