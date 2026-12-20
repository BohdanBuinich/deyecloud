import { render, screen } from "@testing-library/preact";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Health } from "../../../shared/contract";
import { HealthCard } from "./HealthCard";

const T = Date.parse("2026-12-20T18:00:00Z") / 1000;
const health = (over: Partial<Health> = {}): Health => ({
  ok: true, serverTime: T, build: "test", protocol: 2, problems: [], lastPollOk: T - 30, lastError: null,
  battery: { cutoffSoc: 10, cutoffFrom: "default", deyeShutdown: null, deyeRefused: "auth no operation permission" },
  alerts: { recipients: 0, bot: true }, ...over,
});
const answer = (h: Health) => vi.stubGlobal("fetch", vi.fn(async () => Response.json(h)));

afterEach(() => vi.unstubAllGlobals());

describe("HealthCard", () => {
  it("says collection works, where the cutoff comes from, and that alerts reach nobody", async () => {
    answer(health());
    render(<HealthCard />);
    expect(await screen.findByText("Дані збираються")).toBeTruthy();
    expect(screen.getByText(/Прогноз рахує до 10%/).textContent).toContain("Deye не дає цьому обліковому запису");
    expect(screen.getByText("Сповіщення в Telegram нікому не надходять")).toBeTruthy();
  });

  it("names each problem with its start and cause", async () => {
    answer(health({ ok: false, problems: [{ kind: "collection", since: T - 900, cause: "deye", detail: "HTTP 502" }, { kind: "stalled", since: T - 600 }],
      alerts: { recipients: 2, bot: true } }));
    render(<HealthCard />);
    expect(await screen.findByText("Deye не відповідає з 19:45: HTTP 502")).toBeTruthy();
    expect(screen.getByText("Станція не запускала збір з 19:50")).toBeTruthy();
    expect(screen.getByText("Сповіщення в Telegram: 2 отримувачі")).toBeTruthy();
  });
});
