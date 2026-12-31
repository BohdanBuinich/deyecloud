import { renderHook } from "@testing-library/preact";
import { expect, it } from "vitest";
import { useOutgoing } from "./useOutgoing";

interface Props {
  wanted: string | undefined;
  failed: boolean;
}

it("keeps the last value until its replacement is ready, and gives it up when that fails", () => {
  const { result, rerender } = renderHook<ReturnType<typeof useOutgoing<string>>, Props>(
    ({ wanted, failed }) => useOutgoing(wanted, failed),
    { initialProps: { wanted: "day", failed: false } },
  );
  rerender({ wanted: undefined, failed: false });
  expect(result.current).toEqual({ shown: "day", outgoing: true });
  rerender({ wanted: "month", failed: false });
  expect(result.current).toEqual({ shown: "month", outgoing: false });
  rerender({ wanted: undefined, failed: true });
  expect(result.current).toEqual({ shown: undefined, outgoing: false });
});
