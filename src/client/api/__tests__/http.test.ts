import { describe, it, expect, vi } from "vitest";
import { loginError } from "../../../shared/auth";

describe("client: an open app returns to the PIN screen", () => {
  it("shows the operator login configuration error instead of a generic network error", async () => {
    const error = loginError.notConfigured;
    vi.stubGlobal("fetch", async () => Response.json({ ok: false, error }, { status: 503 }));
    try {
      const { postLogin } = await import("../endpoints");
      await expect(postLogin("123456")).resolves.toEqual({ ok: false, error });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("a 401 from a data call signals sign-out; a wrong-PIN 401 does not", async () => {
    const win = new EventTarget();
    vi.stubGlobal("window", win);
    vi.stubGlobal("fetch", async () => new Response('{"error":"unauthorized"}', { status: 401, headers: { "content-type": "application/json" } }));
    const api = { ...(await import("../endpoints")), ...(await import("../http")) };
    let n = 0;
    win.addEventListener(api.SIGNED_OUT, () => n++);
    await api.postLogin("0000");
    expect(n).toBe(0);
    await expect(api.getSettings()).rejects.toThrow("HTTP 401");
    expect(n).toBe(1);
    vi.unstubAllGlobals();
  });

  it("hands the server's build from every answer to the updater", async () => {
    const seen: string[] = [];
    const { installUpdater } = await import("../../app/update");
    installUpdater({ own: "test", storage: { getItem: () => null, setItem: (_k, v) => { seen.push(v); }, removeItem: () => {} }, reload: () => {}, report: () => {} });
    vi.stubGlobal("fetch", async () => Response.json({ role: "public" }, { headers: { "X-App-Build": "newer" } }));
    try {
      const { getSettings } = await import("../endpoints");
      await getSettings();
      expect(seen).toEqual(["newer"]);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
