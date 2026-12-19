/* One-time copy of the old D1 database into the station object.

   node --env-file=.env.vars scripts/migrate-from-d1.mjs <database-id> <dashboard-url>

   Signs in with APP_PIN, reads each table from D1 a page at a time (`cf d1 query`),
   and posts it as NDJSON to /api/_import. Day totals go first, so the samples that
   follow recompute outage minutes for the days they cover; older days keep D1's.
   Copies samples, daily, device_samples, settings and battery channels; tokens,
   sessions, alert state and caches start fresh. D1 itself is left untouched. */
import { spawnSync } from "node:child_process";

const [databaseId, dashboard] = process.argv.slice(2);
if (!/^[0-9a-f-]{36}$/.test(databaseId ?? "") || !URL.canParse(dashboard ?? "")) {
  console.error("Usage: node --env-file=.env.vars scripts/migrate-from-d1.mjs <database-id> <dashboard-url>");
  process.exit(1);
}
const origin = new URL(dashboard).origin;
const pin = process.env.APP_PIN;
if (!/^\d{6,8}$/.test(pin ?? "")) { console.error("Set APP_PIN in .env.vars."); process.exit(1); }

function d1(sql, params = []) {
  const { status, stdout, stderr } = spawnSync("npm", ["exec", "--", "cf", "d1", "query", databaseId, "--quiet", "--body", JSON.stringify({ sql, params })],
    { encoding: "utf8", maxBuffer: 512 * 1024 * 1024 });
  if (status !== 0) throw new Error(`D1 query failed: ${stderr.trim().split("\n").at(-1)}`);
  const out = JSON.parse(stdout.slice(stdout.indexOf("[")));
  if (!out[0]?.success) throw new Error("D1 query was not successful");
  return out[0].results;
}

/** fetch with one retry on a dropped connection; every call here is safe to repeat. */
async function request(url, init) {
  try { return await fetch(url, init); }
  catch { return fetch(url, init); }
}

async function signIn() {
  const res = await request(`${origin}/api/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ pin }) });
  const cookie = res.headers.get("Set-Cookie")?.split(";")[0];
  if (!res.ok || !cookie) throw new Error(`Sign-in failed (HTTP ${res.status})`);
  return cookie;
}

async function post(cookie, table, rows) {
  if (!rows.length) return 0;
  const res = await request(`${origin}/api/_import?table=${table}`, {
    method: "POST", headers: { Cookie: cookie, "Content-Type": "application/x-ndjson" }, body: rows.map((r) => JSON.stringify(r)).join("\n"),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok || !body?.ok) throw new Error(`Import of ${table} failed (HTTP ${res.status}): ${body?.error ?? ""}`);
  return body.inserted;
}

async function exported(cookie, table) {
  const res = await request(`${origin}/api/_export?table=${table}`, { headers: { Cookie: cookie } });
  if (!res.ok) throw new Error(`Export of ${table} failed (HTTP ${res.status})`);
  return (await res.text()).split("\n").filter(Boolean).length;
}

/* Each table: how to read the next page after the last row, and the D1 row count. */
const TABLES = [
  { name: "daily", page: 2000, count: "SELECT COUNT(*) AS n FROM daily",
    next: (last) => d1("SELECT day, gen, use, buy, sell, charge, discharge, outage_min, known_min FROM daily WHERE day > ? ORDER BY day LIMIT 2000", [last?.day ?? ""]) },
  { name: "samples", page: 2000, count: "SELECT COUNT(*) AS n FROM samples",
    next: (last) => d1("SELECT ts, gen_power, use_power, grid_power, batt_power, soc, grid_v FROM samples WHERE ts > ? ORDER BY ts LIMIT 2000", [last?.ts ?? -1]) },
  { name: "device_samples", page: 300, count: "SELECT COUNT(*) AS n FROM device_samples",
    next: (last) => d1("SELECT sn, ts, data FROM device_samples WHERE ts > ? OR (ts = ? AND sn > ?) ORDER BY ts, sn LIMIT 300",
      [last?.ts ?? -1, last?.ts ?? -1, last?.sn ?? ""]) },
  { name: "settings", count: "SELECT COUNT(*) AS n FROM meta WHERE k = 'settings'",
    next: (last) => last ? [] : d1("SELECT v FROM meta WHERE k = 'settings'").map((r) => {
      const s = JSON.parse(r.v);
      return { cap_kwh: s.capKwh ?? null, low_soc: s.lowSoc ?? 20, rate: s.rate ?? null };
    }) },
  { name: "channels", count: "SELECT COUNT(*) AS n FROM meta WHERE k LIKE 'batt_chan_seen_%'",
    next: (last) => last ? [] : d1("SELECT k, v FROM meta WHERE k LIKE 'batt_chan_seen_%'")
      .map((r) => ({ sn: r.k.slice("batt_chan_seen_".length), channels: JSON.parse(r.v) })) },
];

async function run() {
  const cookie = await signIn();
  const report = [];
  for (const t of TABLES) {
    let last = null, read = 0, inserted = 0;
    for (;;) {
      const rows = t.next(last);
      if (!rows.length) break;
      read += rows.length;
      inserted += await post(cookie, t.name, rows);
      last = rows.at(-1);
      process.stdout.write(`\r${t.name}: ${read} read, ${inserted} stored`);
      if (!t.page || rows.length < t.page) break;
    }
    process.stdout.write("\n");
    report.push({ table: t.name, d1: d1(t.count)[0].n, read, stored: inserted, station: await exported(cookie, t.name) });
  }
  console.table(report);
  console.log("D1 is unchanged. Delete it by hand once the new dashboard has been checked.");
}

run().catch((error) => { console.error(error.message); process.exitCode = 1; });
