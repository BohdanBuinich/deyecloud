import { expect, it } from "vitest";
import { withoutGlitches } from "./glitches";
import { NOW as T0 } from "../../../../test/support/readings";

const charges = (...soc: (number | null)[]) =>
  withoutGlitches(soc.map((s, i) => ({ ts: T0 + i * 180, soc: s }))).map((s) => s.soc);

it("does not know the charge where it jumped, in either direction", () => {
  expect(charges(80, 0, 81)).toEqual([80, null, 81]);
  expect(charges(84, 95, 95)).toEqual([84, null, 95]);
});

it("keeps a charge that moves as a battery can, down to 0 %", () => {
  expect(charges(6, 4, null, 2, 0)).toEqual([6, 4, null, 2, 0]);
});
