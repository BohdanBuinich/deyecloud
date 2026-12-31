import { afterEach, describe, it, expect, vi } from "vitest";

import { getSettings, postLogin } from "./endpoints";
import { SIGNED_OUT } from "./http";
import { outdated } from "../app/version";

afterEach(() => {
  vi.unstubAllGlobals();
  outdated.value = false;
});

describe("station HTTP client", () => {
  it("rejects a malformed success so the previous good value stays visible", async () => {
    vi.stubGlobal("fetch", async () => new Response("{"));
    await expect(getSettings()).rejects.toThrow(SyntaxError);
  });

  it("keeps a newer login when an earlier request returns 401", async () => {
    const win = new EventTarget();
    const expired = vi.fn<() => void>();
    win.addEventListener(SIGNED_OUT, expired);
    vi.stubGlobal("window", win);
    const pending = Promise.withResolvers<Response>();
    vi.stubGlobal(
      "fetch",
      vi
        .fn<typeof fetch>()
        .mockReturnValueOnce(pending.promise)
        .mockResolvedValueOnce(Response.json({ ok: true })),
    );
    const older = getSettings();
    await postLogin("123456");
    pending.resolve(new Response(null, { status: 401 }));
    await expect(older).rejects.toThrow("HTTP 401");
    expect(expired).not.toHaveBeenCalled();
  });

  it("shows the operator login configuration error instead of a generic network error", async () => {
    const error = "operator_not_configured";
    vi.stubGlobal("fetch", async () => Response.json({ ok: false, error }, { status: 503 }));
    await expect(postLogin("123456")).resolves.toEqual({ ok: false, error });
  });

  it("a 401 from a data call signals sign-out; a wrong-PIN 401 does not", async () => {
    const win = new EventTarget();
    vi.stubGlobal("window", win);
    vi.stubGlobal(
      "fetch",
      async () =>
        new Response('{"error":"unauthorized"}', { status: 401, headers: { "content-type": "application/json" } }),
    );
    let n = 0;
    win.addEventListener(SIGNED_OUT, () => n++);
    await postLogin("0000");
    expect(n).toBe(0);
    await expect(getSettings()).rejects.toThrow("HTTP 401");
    expect(n).toBe(1);
  });

  it("notes the build of every answer", async () => {
    vi.stubGlobal("fetch", async () => Response.json({ role: "public" }, { headers: { "X-App-Build": "newer" } }));
    expect(outdated.value).toBe(false);
    await getSettings();
    expect(outdated.value).toBe(true);
  });
});
