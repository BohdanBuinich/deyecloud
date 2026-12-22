import { describe, expect, it, vi } from "vitest";
import { storeOver } from "./storage";
import { makeUpdater, type UpdaterDeps } from "./update";

function setup(own = "b1") {
  const m = new Map<string, string>();
  const store = storeOver(() => ({ getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: (k: string) => { m.delete(k); } }));
  const reload = vi.fn<UpdaterDeps["reload"]>(), report = vi.fn<UpdaterDeps["report"]>();
  return { check: makeUpdater({ own, store, reload, report }), reload, report };
}

describe("updating an outdated page", () => {
  it("reloads once when the server runs another build", () => {
    const { check, reload, report } = setup();
    check("b2");
    expect(reload).toHaveBeenCalledTimes(1);
    expect(report).toHaveBeenCalledWith(expect.objectContaining({ k: "skew", own: "b1", server: "b2" }));
  });

  it("never reloads twice for the same server build, so a stale cache cannot loop", () => {
    const { check, reload } = setup();
    check("b2");
    check("b2");
    expect(reload).toHaveBeenCalledTimes(1);
    check("b3");
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it("does nothing for the same build, no build, or a dev build", () => {
    const { check, reload } = setup();
    check("b1");
    check(null);
    check("");
    check("dev");
    expect(reload).not.toHaveBeenCalled();
    const dev = setup("dev");
    dev.check("b2");
    expect(dev.reload).not.toHaveBeenCalled();
  });
});
