import { runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { dayAt } from "../../../shared/siteTime";
import { call, openSocket, stationStub } from "../../../../test/support/worker";
import type { Station } from "../Station";
import type { Sql } from "../storage/sql";

const usage = () => runInDurableObject(stationStub(), (s: Station) => (s as unknown as { sql: Sql }).sql.usage());

async function cost(action: () => Promise<unknown>) {
  const before = await usage();
  await action();
  const after = await usage();
  return { read: after.rowsRead - before.rowsRead, written: after.rowsWritten - before.rowsWritten };
}

describe("Free-plan cost of pages", () => {
  it("measures connects, status calls and collections", async () => {
    // A day of samples, as a busy station holds in the evening.
    await runInDurableObject(stationStub(), (s: Station) => {
      const sql = (s as unknown as { sql: Sql }).sql;
      const now = Math.floor(Date.now() / 1000);
      for (let t = now - 20 * 3600; t < now - 600; t += 60) sql.run("INSERT OR IGNORE INTO samples (ts, use_power, grid_power, batt_power, soc, grid_v) VALUES (?, 900, 900, 0, 80, 230)", t);
      // Months of outages behind it: a page must not pay for the whole history.
      for (let i = 0; i < 1000; i++) {
        const start = now - 21 * 3600 - (1000 - i) * 3600;
        sql.run("INSERT INTO grid_spans (start, end, on_grid) VALUES (?, ?, ?)", start, start + 1800, i % 2);
      }
    });
    await runDurableObjectAlarm(stationStub());
    await runInDurableObject(stationStub(), (s: Station) => (s as unknown as { sql: Sql }).sql.run("DELETE FROM reading")); // a new one is due
    const date = dayAt(Date.now() / 1000, "Europe/Kyiv"), after = Math.floor(Date.now() / 1000) - 120;
    const results = {
      collection: await cost(() => runDurableObjectAlarm(stationStub())),
      connectWhole: await cost(async () => { const s = await openSocket(); await s.next(); s.ws.close(); }),
      connectHolding: await cost(async () => { const s = await openSocket(`?date=${date}&after=${after}`); await s.next(); s.ws.close(); }),
      statusHolding: await cost(() => call(`/api/status?date=${date}&after=${after}`).then((r) => r.text())),
    };
    console.log(JSON.stringify(results));
    expect(results.collection.read).toBeLessThan(2000); // a day of samples for the forecast, once
    expect(results.connectHolding.read).toBeLessThan(50);
    expect(results.connectHolding.written).toBe(0);
  });
});
