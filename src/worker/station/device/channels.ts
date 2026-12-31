/* The battery channels an inverter has shown to be wired.

   A `BatteryCurrentN` point that has never carried current is a placeholder of the
   inverter model; one that has is a real channel. A channel, once known, stays known,
   and only a fresh reading from an online inverter can teach one. */
import type { DeviceData } from "../../../shared/contract";
import { channelOf } from "../../../shared/measures";
import type { Sql } from "../storage/sql";
import { upsert } from "../storage/upsert";

const LIVE_A = 1;

/** Channels seen carrying current, by number, with the time each was last seen. */
type Channels = Record<string, number>;

function seenChannels(sql: Sql, sn: string): Channels {
  const row = sql.one<{ channels: string }>("SELECT channels FROM device WHERE sn = ?", sn);
  return row ? (JSON.parse(row.channels) as Channels) : {};
}

const storeChannels = upsert("device", "sn", ["channels"], "replace");

/** Adds channels to those the inverter has shown; false when they were all known as recently. */
export function learnChannels(sql: Sql, sn: string, seen: Channels): boolean {
  const known = seenChannels(sql, sn);
  const newer = Object.entries(seen).filter(([n, at]) => at > (known[n] ?? 0));
  if (!newer.length) return false;
  return storeChannels(sql, { sn, channels: JSON.stringify({ ...known, ...Object.fromEntries(newer) }) });
}

/** The channels a report shows carrying current. */
export const liveChannels = (points: DeviceData[], at: number): Channels =>
  Object.fromEntries(
    points.flatMap(({ key, value }) => {
      const channel = channelOf(key);
      return channel != null && Math.abs(Number(value)) >= LIVE_A ? [[channel, at]] : [];
    }),
  );

export const deviceChannels = (sql: Sql, sn: string): number[] =>
  Object.keys(seenChannels(sql, sn))
    .map(Number)
    .filter(Number.isFinite)
    .sort((a, b) => a - b);
