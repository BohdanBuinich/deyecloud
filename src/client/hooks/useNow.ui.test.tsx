import { act, renderHook } from "@testing-library/preact";
import { afterEach, expect, it } from "vitest";
import { serverClock } from "../live/clock";
import { useNow } from "./useNow";

afterEach(() => {
  serverClock.offset.value = 0;
});

it("follows the server's clock as soon as it is known", () => {
  const { result } = renderHook(() => useNow());
  const phone = result.current;
  void act(() => serverClock.observe(phone + 600, phone));
  expect(result.current).toBeCloseTo(phone + 600, 3);
});
