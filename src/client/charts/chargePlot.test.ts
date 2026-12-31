import { describe, expect, it } from "vitest";
import { chargePlot } from "./chargePlot";

const plot = { from: 0, to: 3600, x: (time: number) => time / 60, y: (soc: number) => (100 - soc) * 0.7 };

describe("chargePlot", () => {
  it("removes subpixel stairs while keeping the original endpoints", () => {
    const readings = [100, 100, 99, 99, 98, 98, 97, 97].map((soc, i) => ({ ts: i * 180, soc }));
    const result = chargePlot(readings, plot);
    expect(result.line).toBe("M0.0 0.0L21.0 2.1");
    expect(result.area).toBe("M0.0 70L0.0 0.0L21.0 2.1L21.0 70Z");
  });

  it("shows a substantial dip, leaves gaps open and marks a single reading", () => {
    const readings = [
      { ts: 0, soc: 100 },
      { ts: 180, soc: 90 },
      { ts: 360, soc: 100 },
      { ts: 1500, soc: 100 },
      { ts: 1680, soc: 95 },
      { ts: 3000, soc: 100 },
    ];
    const result = chargePlot(readings, plot);
    expect(result.line).toBe("M0.0 0.0L3.0 7.0L6.0 0.0 M25.0 0.0L28.0 3.5");
    expect(result.isolated).toEqual([{ x: 50, y: 0 }]);
  });
});
