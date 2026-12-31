/* Shapes of the Deye device payload shared by the Worker and the browser. */

/** One measure point from /device/latest: Deye key, raw value, unit. */
export interface DeviceData {
  key: string;
  value: string;
  unit: string;
}

/** One entry of Deye's station alarm log. `end` is null while the alarm is ongoing. */
export interface DeyeAlert {
  alertId: string;
  deviceSn: string;
  name: string;
  level: number;
  impact: number;
  start: number;
  end: number | null;
  status: number;
}

/** Deye's alarm levels: 1 is a warning, from 2 on a fault. */
export const isFault = ({ level }: Pick<DeyeAlert, "level">): boolean => level >= 2;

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

export interface TrendPoint {
  t: number;
  avg: number;
  min: number;
  max: number;
  /** Grid phase only. Minimum of the readings that reached the grid threshold. */
  minOn?: number | null;
}

export interface TrendSeries {
  unit: string | null;
  points: TrendPoint[];
}
export interface DeviceHistory {
  sn: string;
  days: number;
  bucketSeconds: number;
  from: number;
  to: number;
  series: Record<string, TrendSeries>;
}
