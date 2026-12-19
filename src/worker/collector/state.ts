/* Everything a tick needs from `meta`, read in one query. */
const KEYS = ["building_power", "last_telemetry", "last_prune", "batt_health_60", "batt_config", "outage_backfill"] as const;
const CHANNELS = "batt_chan_seen_";

export class TickState {
  private constructor(private readonly values: Map<string, string>) {}

  static async load(db: D1Database): Promise<TickState> {
    const { results } = await db.prepare(`SELECT k, v FROM meta WHERE k IN (${KEYS.map(() => "?").join(",")}) OR k LIKE '${CHANNELS}%'`)
      .bind(...KEYS).all<{ k: string; v: string }>();
    return new TickState(new Map(results.map((r) => [r.k, r.v])));
  }

  raw(key: string): string | undefined { return this.values.get(key); }

  json<T>(key: string): T | null {
    const v = this.values.get(key);
    if (v == null) return null;
    try { return JSON.parse(v) as T; } catch { return null; }
  }

  number(key: string): number | null {
    const n = Number(this.values.get(key));
    return this.values.has(key) && Number.isFinite(n) ? n : null;
  }

  channelSerials(): string[] {
    return [...this.values.keys()].filter((k) => k.startsWith(CHANNELS)).map((k) => k.slice(CHANNELS.length));
  }

  channels(sn: string): string | undefined { return this.values.get(CHANNELS + sn); }
}
