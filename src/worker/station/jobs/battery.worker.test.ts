import { runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { expect, it } from "vitest";
import { stationStub } from "../../../../test/support/worker";
import type { Station } from "../Station";
import type { Sql } from "../storage/sql";
import { analyseBattery } from "./battery";

const DAY = 86_400;

it("measures the battery analysis on a full station", async () => {
  await runDurableObjectAlarm(stationStub()); // the mock inverter's snapshot
  const cost = await runInDurableObject(stationStub(), (s: Station) => {
    const sql = (s as unknown as { sql: Sql }).sql;
    const now = Math.floor(Date.now() / 1000);
    const sn = sql.one<{ sn: string }>("SELECT sn FROM device")!.sn;
    sql.tx(() => {
      // 60 days at Deye's usual three minutes, a daily cycle between 20 and 100 %.
      for (let t = now - 60 * DAY; t < now; t += 180) {
        const phase = ((t % DAY) / DAY) * 2 * Math.PI;
        sql.run("INSERT OR IGNORE INTO samples (ts, batt_power, soc) VALUES (?, ?, ?)", t, -2000 * Math.cos(phase), 60 + 40 * Math.sin(phase));
      }
      // 30 days of inverter history every 15 minutes, 60 measure points each.
      const points = (soc: number) => JSON.stringify([
        { key: "BatteryVoltage", value: "51.2" }, { key: "BMSSOC", value: String(soc) },
        ...Array.from({ length: 58 }, (_, i) => ({ key: `Point${i}`, value: "1" })),
      ]);
      for (let t = now - 30 * DAY; t < now; t += 900) sql.run("INSERT OR IGNORE INTO device_samples (sn, ts, data) VALUES (?, ?, ?)", sn, t, points(50));
      sql.run("UPDATE device SET mid_v = 51.23, channels = '{\"1\":1}' WHERE sn = ?", sn);
    });
    const before = sql.usage();
    const analysis = analyseBattery(sql, now, "Europe/Kyiv");
    const after = sql.usage();
    return { read: after.rowsRead - before.rowsRead, written: after.rowsWritten - before.rowsWritten, ratedKwh: analysis?.ratedKwh };
  });
  console.log(JSON.stringify({ batteryAnalysis: cost }));
  // 28,800 samples in 60 days; before: 254,087 rows, four times a day.
  expect(cost.read).toBeLessThan(30_000);
  expect(cost.written).toBe(0);
  expect(cost.ratedKwh).toBe(59.9); // 1170 Ah at 51.23 V
});
