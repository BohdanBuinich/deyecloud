/* Shapes of the Deye device payload shared by the Worker and the browser. */

/** One measure point from /device/latest: Deye key, raw value, unit. */
export interface DeviceData { key: string; value: string; unit: string }

/** One entry of Deye's station alarm log. `end` is null while the alarm is ongoing. */
export interface DeyeAlert { alertId: string; deviceSn: string; name: string; level: number; impact: number; start: number; end: number | null; status: number }

export interface DeviceSnapshot {
  sn: string;
  type: string;
  online: boolean;
  collectionTime: number;
  dataList: DeviceData[];
  availability?: { status: "online" | "offline" | "unknown" };
  gridNominal?: { v?: number; hz?: number };
  alarms?: { active: DeyeAlert[]; recent: DeyeAlert[] };
  battChannelsActive?: number[];
}
