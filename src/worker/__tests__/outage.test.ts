import { describe, expect, it } from "vitest";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { outageMinutes, SAMPLE_SPAN_S, spans, type Sample } from "../../shared/power";
import { dayOutages, type DayWindow } from "../collector/outage";

function d1(sqlite: DatabaseSync) {
  return {
    prepare(sql: string) {
      const bind = (...args: SQLInputValue[]) => ({
        bind,
        async all() { return { results: sqlite.prepare(sql).all(...args) }; },
        async run() { return { meta: sqlite.prepare(sql).run(...args) }; },
      });
      return bind();
    },
  } as unknown as D1Database;
}

// A deterministic generator: runs of mains / battery / ambiguous readings with jittered
// spacing and occasional long holes, the shapes the collector really stores.
function randomSamples(seed: number, from: number, count: number): Sample[] {
  let x = seed;
  const rnd = () => ((x = (x * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const out: Sample[] = [];
  let ts = from;
  for (let i = 0; i < count; i++) {
    ts += rnd() < 0.05 ? 600 + Math.floor(rnd() * 3600) : 60 * (1 + Math.floor(rnd() * 5));
    const kind = rnd();
    const voltage = rnd() < 0.5;
    out.push({
      ts,
      use_power: 1500,
      grid_v: voltage ? (kind < 0.4 ? 0 : 230) : null,
      grid_power: voltage ? null : kind < 0.3 ? 0 : kind < 0.6 ? 2000 : 10,
      batt_power: voltage ? null : kind < 0.3 ? 1500 : kind < 0.45 ? -600 : 5,
      soc: 50,
    });
  }
  return out;
}

describe("day outage minutes in SQL", () => {
  it.each([1, 2, 3, 4, 5, 6, 7, 8])("matches the shared span model (seed %i)", async (seed) => {
    const sqlite = new DatabaseSync(":memory:");
    sqlite.exec("CREATE TABLE samples (ts INTEGER PRIMARY KEY, use_power REAL, grid_power REAL, batt_power REAL, soc REAL, grid_v REAL)");
    const start = 1_797_640_000;
    const samples = randomSamples(seed, start - 4000, 900);
    const insert = sqlite.prepare("INSERT INTO samples VALUES (?,?,?,?,?,?)");
    for (const s of samples) insert.run(s.ts, s.use_power, s.grid_power, s.batt_power, s.soc, s.grid_v ?? null);
    const days: DayWindow[] = [0, 1, 2].map((i) => ({ day: `d${i}`, from: start + i * 86400, to: start + (i + 1) * 86400 }));
    const until = start + 2 * 86400 + 40_000;

    const window = samples.filter((s) => s.ts >= days[0].from - SAMPLE_SPAN_S && s.ts <= until);
    const sp = spans(window, until);
    const expected = days.map(({ day, from, to }) => ({ day, ...outageMinutes(sp, from, Math.min(to, until)) }));
    expect(await dayOutages(d1(sqlite), days, until)).toEqual(expected);
  });
});
