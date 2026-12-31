/* The inverter's latest snapshot: what the operator's screens and the forecast read. */
import type { DeviceSnapshot, DeyeAlert } from "../../../shared/contract";
import { DAY_S } from "../../../shared/durations";
import { isObservationTime, STALE_AFTER_S } from "../../../shared/freshness";
import type { DeviceReport } from "../../deye/inverter";
import type { DeviceIdentity } from "../../deye/station";
import type { Sql } from "../storage/sql";

/** Deye's `deviceState` of an inverter: 1 online, 2 in alarm, 3 offline. */
export const OFFLINE = 3;
const RECENT_ALARMS_S = 7 * DAY_S,
  RECENT_ALARMS_MAX = 20;

/** The inverters to monitor, primary first. A station without inverter types monitors every non-collector. */
export function monitoredDevices(inventory: DeviceIdentity[]): DeviceIdentity[] {
  const inverters = inventory.filter((d) => /INVERTER|HYBRID|STORAGE|PCS/i.test(d.type));
  return inverters.length ? inverters : inventory.filter((d) => d.type !== "COLLECTOR");
}

export function buildSnapshot(
  device: DeviceIdentity,
  report: DeviceReport,
  alarms: DeyeAlert[] | null,
  channels: number[],
  now: number,
  nominal: { v?: number; hz?: number },
): DeviceSnapshot {
  const at = report.at!;
  const offline = report.state === OFFLINE || device.connected === false;
  const stale = now - at > STALE_AFTER_S;
  const confirmed = (report.state != null && [1, 2].includes(report.state)) || device.connected === true;
  const own = alarms?.filter((a) => !a.deviceSn || a.deviceSn === device.sn);
  return {
    sn: device.sn,
    type: device.type,
    collectionTime: at,
    dataList: report.points,
    online: !offline && !stale && confirmed,
    availability: { status: offline || stale ? "offline" : confirmed ? "online" : "unknown" },
    gridNominal: nominal,
    alarms: own
      ? {
          active: own.filter((a) => a.end == null),
          recent: own
            .filter((a): a is DeyeAlert & { end: number } => a.end != null && a.end >= now - RECENT_ALARMS_S)
            .sort((a, b) => b.end - a.end)
            .slice(0, RECENT_ALARMS_MAX),
        }
      : undefined,
    battChannelsActive: channels.length ? channels : undefined,
  };
}

export function storeSnapshot(sql: Sql, snapshot: DeviceSnapshot): void {
  sql.run(
    `INSERT INTO device (sn, snapshot, snapshot_at) VALUES (?, ?, ?)
    ON CONFLICT(sn) DO UPDATE SET snapshot = excluded.snapshot, snapshot_at = excluded.snapshot_at
    WHERE device.snapshot_at IS NULL OR excluded.snapshot_at >= device.snapshot_at`,
    snapshot.sn,
    JSON.stringify(snapshot),
    snapshot.collectionTime,
  );
}

/** The newest snapshot, or null before the first one. */
export function readDevice(sql: Sql, now: number): DeviceSnapshot | null {
  const row = sql.one<{ snapshot: string }>(
    "SELECT snapshot FROM device WHERE snapshot IS NOT NULL ORDER BY snapshot_at DESC LIMIT 1",
  );
  const snapshot = row && (JSON.parse(row.snapshot) as DeviceSnapshot);
  return snapshot && isObservationTime(snapshot.collectionTime, now) ? snapshot : null;
}

/** Samples describe the whole station: they speak of one battery only when it has one inverter. */
export function hasOneInverter(sql: Sql): boolean {
  const inventory = sql.one<{ inventory: string | null }>("SELECT inventory FROM health")?.inventory;
  return inventory != null && monitoredDevices(JSON.parse(inventory) as DeviceIdentity[]).length === 1;
}
