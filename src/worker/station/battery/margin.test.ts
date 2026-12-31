import { describe, expect, it } from "vitest";
import { NOW as T0 } from "../../../../test/support/readings";
import { runtimeMargin } from "./margin";

const CAP = 60;
const history = (days: number, watts: (hour: number) => number | null) =>
  Array.from({ length: days * 480 }, (_, i) => ({ ts: T0 + i * 180, use_power: watts(i / 20) }));

describe("runtimeMargin", () => {
  it("keeps a least margin for a load that never changes", () => {
    expect(
      runtimeMargin(
        history(7, () => 3200),
        CAP,
      ),
    ).toBe(0.1);
  });

  it("widens with a load that stops for hours, up to a limit", () => {
    const pausing = runtimeMargin(
      history(7, (h) => (h % 50 < 11 ? 2600 : 3200)),
      CAP,
    )!;
    expect(pausing).toBeGreaterThan(0.1);
    expect(pausing).toBeLessThan(0.3);
    expect(
      runtimeMargin(
        history(10, (h) => (h % 72 < 36 ? 800 : 6000)),
        CAP,
      ),
    ).toBe(0.3);
  });

  it("does not count hours without output as a mistake", () => {
    expect(
      runtimeMargin(
        history(10, (h) => (h > 120 && h < 128 ? 0 : 3200)),
        CAP,
      ),
    ).toBe(0.1);
  });

  it("does not judge by a few replays", () => {
    expect(runtimeMargin([], CAP)).toBeNull();
    expect(
      runtimeMargin(
        history(0.75, () => 3200),
        CAP,
      ),
    ).toBeNull();
  });

  it("does not replay across a hole in the readings", () => {
    // Every replay would need the four hours missing from each half day.
    expect(
      runtimeMargin(
        history(7, (h) => (h % 12 < 4 ? null : 1000)),
        300,
      ),
    ).toBeNull();
  });
});
