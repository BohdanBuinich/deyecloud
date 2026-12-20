/* How long the battery lasts. It counts down to the charge at which the inverter shuts
   down (the cutoff), never to 0 %. Off mains it gives a range: sooner at the highest
   draw of the last hour, later at the 15-minute average, because an evening load
   swings by half within minutes. Past four days an answer is only "longer than that":
   an Eta then has `beyond` and stops at the horizon. A field is left out when there is
   no honest answer. */

export interface Eta { hours: number; at: number; beyond?: true }
export interface Forecast {
  /** Off mains: when the battery reaches the cutoff. */
  empty?: { from: Eta; to: Eta };
  /** On mains: when the battery is full at the current charge rate. */
  full?: Eta;
  /** On mains: how long the battery would carry the present load. */
  reserve?: Eta;
}

export interface ForecastInput {
  soc: number | null;
  capKwh: number | null;
  cutoffSoc: number;
  /** Battery power averaged over 15 minutes (W, + discharge / − charge). */
  avgBattW: number | null;
  /** The high battery draw of the last hour off mains (W), when known. */
  highBattW: number | null;
  loadW: number | null;
  gridOn: boolean;
  now: number;
}

/** Runtimes past this many hours are given only as "longer than". */
export const HORIZON_H = 96;
const FULL_WITHIN_H = 48;
const IDLE_W = 50;

export function forecast(o: ForecastInput): Forecast {
  const { soc, capKwh, cutoffSoc, avgBattW, loadW, now } = o;
  if (soc == null || !Number.isFinite(soc) || !capKwh || !Number.isFinite(capKwh) || capKwh <= 0) return {};
  const usableKwh = Math.max(0, (soc - cutoffSoc) / 100) * capKwh;
  const eta = (hours: number): Eta => ({ hours, at: Math.round((now + hours * 3600) / 300) * 300 });
  const runtime = (watts: number): Eta | undefined => {
    if (!Number.isFinite(watts) || watts <= 0 || !(usableKwh > 0)) return undefined;
    const hours = usableKwh / (watts / 1000);
    return hours > HORIZON_H ? { ...eta(HORIZON_H), beyond: true } : eta(hours);
  };
  if (!o.gridOn) {
    if (avgBattW == null || avgBattW < IDLE_W) return {};
    const from = runtime(Math.max(avgBattW, o.highBattW ?? avgBattW));
    const to = runtime(avgBattW);
    return from && to ? { empty: { from, to } } : {};
  }
  const result: Forecast = {};
  if (avgBattW != null && Number.isFinite(avgBattW) && avgBattW < -IDLE_W && soc < 99) {
    const hours = ((100 - soc) / 100) * capKwh / (-avgBattW / 1000);
    if (hours > 0 && hours < FULL_WITHIN_H) result.full = eta(hours);
  }
  const reserve = loadW != null && loadW > IDLE_W ? runtime(loadW) : undefined;
  if (reserve) result.reserve = reserve;
  return result;
}
