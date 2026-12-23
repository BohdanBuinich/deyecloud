import { runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { expect, it } from "vitest";
import { stationStub } from "../../../../test/support/worker";
import type { Station } from "../Station";
import type { Sql } from "../storage/sql";
import { batteryJob } from "./battery";
import type { JobContext } from "./types";

const DAY = 86_400;

it("reads each sample of a full station once", async () => {
  await runDurableObjectAlarm(stationStub()); // the mock inverter's snapshot
  const { rowsRead, learned } = await runInDurableObject(stationStub(), async (s: Station) => {
    const sql = (s as unknown as { sql: Sql }).sql;
    const now = Math.floor(Date.now() / 1000);
    sql.tx(() => {
      // 60 days at Deye's usual three minutes, a daily cycle between 20 and 100 %.
      for (let t = now - 60 * DAY; t < now; t += 180) {
        const phase = ((t % DAY) / DAY) * 2 * Math.PI;
        sql.run("INSERT OR IGNORE INTO samples (ts, use_power, batt_power, soc) VALUES (?, 2000, ?, ?)", t, -2000 * Math.cos(phase), 60 + 40 * Math.sin(phase));
      }
    });
    const before = sql.usage().rowsRead;
    const { state } = await batteryJob.run({ sql, now, zone: "Europe/Kyiv" } as JobContext, batteryJob.initial);
    return { rowsRead: sql.usage().rowsRead - before, learned: state };
  });
  expect(rowsRead).toBeLessThan(30_000); // 28,800 samples in 60 days
  expect(learned.health?.ratedKwh).toBe(59.9); // 1170 Ah at 51.2 V
  expect(learned.margin).toBeLessThan(0.3); // learned, not the default
});
