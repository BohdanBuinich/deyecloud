import { render as renderTested } from "@testing-library/preact";
import { render } from "preact";
import { expect, it, vi } from "vitest";
import { lazy } from "./lazy";

const Screen = () => <p>ready</p>;

it("shows a screen that arrives after its first draw but before its first effect", async () => {
  let arrive = (_: typeof Screen) => {};
  const Lazy = lazy(
    () =>
      new Promise<typeof Screen>((resolve) => {
        arrive = resolve;
      }),
  );
  Lazy.preload();
  const page = document.createElement("div");
  render(<Lazy />, page); // Preact itself: effects wait for the next frame, as in a browser
  arrive(Screen);
  await vi.waitFor(() => expect(page.innerHTML).toBe("<p>ready</p>"));
});

it("shows a preloaded screen at once", async () => {
  const Lazy = lazy(() => Promise.resolve(Screen));
  Lazy.preload();
  await Promise.resolve();
  expect(renderTested(<Lazy />).container.innerHTML).toBe("<p>ready</p>");
});
