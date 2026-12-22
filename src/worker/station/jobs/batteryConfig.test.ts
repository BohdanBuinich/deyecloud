import { describe, expect, it, vi } from "vitest";
import { fakeDeye } from "../../../../test/support/deye";
import { station } from "../../../../test/support/sql";
import { batteryConfigJob } from "./batteryConfig";
import { readBatteryConfig } from "../device/batteryConfig";

const NOW = 1_797_000_000;

describe("batteryConfig job", () => {
  it("stores the inverter's shutdown level once a day", async () => {
    const sql = station();
    const { deye } = fakeDeye(sql, { "/config/battery": { success: true, battShutDownCapacity: 15, battLowCapacity: 25 } }, () => NOW);
    const out = await batteryConfigJob.run({ sql, deye, now: NOW, zone: "Europe/Kyiv", sn: "SN1" } as never, null);
    expect(out).toEqual({ state: null, next: NOW + 86_400 });
    expect(readBatteryConfig(sql)).toEqual({ shutdown: 15, low: 25 });
  });

  it("keeps Deye's refusal as its state and asks again only the next day", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const sql = station();
    const { deye } = fakeDeye(sql, { "/config/battery": { success: false, code: "2101042", msg: "auth no operation permission" } }, () => NOW);
    const out = await batteryConfigJob.run({ sql, deye, now: NOW, zone: "Europe/Kyiv", sn: "SN1" } as never, null);
    expect(out.next).toBe(NOW + 86_400);
    expect(out.state?.error).toContain("no operation permission");
    expect(readBatteryConfig(sql)).toBeNull();
  });
});
