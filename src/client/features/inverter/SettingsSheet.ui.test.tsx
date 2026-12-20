import { fireEvent, render, screen } from "@testing-library/preact";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Settings } from "../../api/endpoints";
import { SettingsSheet } from "./SettingsSheet";

afterEach(() => vi.unstubAllGlobals());

describe("SettingsSheet", () => {
  it("saves the cutoff the operator types and refuses one out of range", async () => {
    const posted: unknown[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === "POST") { posted.push(JSON.parse(typeof init.body === "string" ? init.body : "null")); return Response.json({ ok: true, settings: posted.at(-1) }); }
      return Response.json({ capKwh: null, lowSoc: 20, cutoffSoc: null, rate: null });
    }));
    const onSaved = vi.fn<(s: Settings) => void>();
    render(<SettingsSheet measuredCap={null} onClose={() => {}} onSaved={onSaved} />);
    const cutoff = await screen.findByLabelText<HTMLInputElement>("Вимкнення інвертора при");

    fireEvent.input(cutoff, { target: { value: "70" } });
    fireEvent.blur(cutoff);
    expect(screen.getByText("Ціле число від 0 до 50")).toBeTruthy();

    fireEvent.input(cutoff, { target: { value: "15" } });
    fireEvent.click(screen.getByText("Зберегти"));
    await vi.waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(posted).toEqual([{ capKwh: null, lowSoc: 20, cutoffSoc: 15, rate: null }]);
  });
});
