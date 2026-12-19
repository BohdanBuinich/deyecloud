import { describe, it, expect } from "vitest";
import { skyPhase as phaseIn, sunPos as positionIn, siteMinutes as minutesIn, feelsLike, skyWx } from "../weather";
import { KYIV } from "../siteTime";

const siteMinutes = (now: Date) => minutesIn(now, KYIV);
const skyPhase = (now: Date, rise?: string, set?: string) => phaseIn(now, rise, set, KYIV);
const sunPos = (now: Date, sun: Parameters<typeof positionIn>[1]) => positionIn(now, sun, KYIV);

const at = (hhmm: string) => new Date(`2026-10-08T${hhmm}:00+03:00`);
const SUN = { rise: "06:07", set: "18:03", arc: [0, 30, 60, 30, 0] };

describe("sky — Kyiv clock, never the viewer's", () => {
  it("siteMinutes reads UTC+3 in October regardless of the runtime TZ", () => {
    expect(siteMinutes(at("00:00"))).toBe(0);
    expect(siteMinutes(at("12:05"))).toBe(12 * 60 + 5);
    expect(siteMinutes(at("23:59"))).toBe(23 * 60 + 59);
  });
  it("phases from sunrise/sunset", () => {
    expect(skyPhase(at("03:00"), SUN.rise, SUN.set)).toBe("night");
    expect(skyPhase(at("06:20"), SUN.rise, SUN.set)).toBe("dawn");
    expect(skyPhase(at("12:00"), SUN.rise, SUN.set)).toBe("day");
    expect(skyPhase(at("17:15"), SUN.rise, SUN.set)).toBe("golden");
    expect(skyPhase(at("18:10"), SUN.rise, SUN.set)).toBe("dusk");
    expect(skyPhase(at("19:00"), SUN.rise, SUN.set)).toBe("night");
  });
  it("sun on its arc: noon at the top, down outside rise→set", () => {
    const noon = sunPos(at("12:05"), SUN)!;
    expect(noon.x).toBeCloseTo(0.5, 2); expect(noon.elev).toBeCloseTo(60, 0);
    expect(sunPos(at("05:00"), SUN)).toBeNull();
    expect(sunPos(at("19:00"), SUN)).toBeNull();
  });
});

it("reads Kyiv's repeated autumn hour consistently", () => {
  expect(minutesIn(new Date("2026-10-25T00:30:00Z"), KYIV)).toBe(210);
  expect(minutesIn(new Date("2026-10-25T01:30:00Z"), KYIV)).toBe(210);
});

describe("sky — invalid rise/set never becomes 00:00", () => {
  it("placeholder '—' → no sun, clock-default phases", () => {
    expect(sunPos(at("12:00"), { rise: "—", set: "18:00", arc: SUN.arc })).toBeNull();
    expect(sunPos(at("12:00"), { rise: "06:00", set: "" })).toBeNull();
    expect(skyPhase(at("03:00"), "—", "18:00")).toBe("night");
    expect(skyPhase(at("12:00"), "—", "—")).toBe("day");
    expect(skyPhase(at("12:00"), "25:00", "18:00")).toBe("day");
  });
});

describe("feelsLike / skyWx", () => {
  it("heat index only when warm and humid", () => {
    expect(feelsLike(25, 90)).toBe(25);
    expect(feelsLike(32, 30)).toBe(32);
    expect(feelsLike(32, 70)).toBeGreaterThan(38);
    expect(feelsLike(32, 70)).toBeLessThan(42);
  });
  it("maps normalized condition codes to sky visuals", () => {
    expect([1, 2, 3, 5, 8, 12].map(skyWx)).toEqual(["clear", "partly", "cloud", "rain", "storm", "clear"]);
  });
});
