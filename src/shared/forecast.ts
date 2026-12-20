/* How long the battery lasts. It counts down to the charge at which the inverter shuts
   down (the cutoff), never to 0 %. Off mains it gives a range: sooner at the highest
   draw of the last hour, later at the 15-minute average, because an evening load
   swings by half within minutes. A field is left out when there is no honest answer. */

export interface Eta { hours: number; at: number }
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

const IDLE_W = 50;

export function forecast(o: ForecastInput): Forecast {
  const { soc, capKwh, cutoffSoc, avgBattW, loadW, now } = o;
  if (soc == null || !capKwh || capKwh <= 0) return {};
  const usableKwh = Math.max(0, (soc - cutoffSoc) / 100) * capKwh;
  const eta = (hours: number, max: number): Eta | undefined =>
    hours > 0 && hours < max ? { hours, at: Math.round((now + hours * 3600) / 300) * 300 } : undefined;
  const f: Forecast = {};
  if (!o.gridOn) {
    if (avgBattW == null || avgBattW < IDLE_W) return f;
    const later = eta(usableKwh / (avgBattW / 1000), 96);
    const sooner = eta(usableKwh / (Math.max(avgBattW, o.highBattW ?? avgBattW) / 1000), 96);
    if (later && sooner) f.empty = { from: sooner, to: later };
    return f;
  }
  if (avgBattW != null && avgBattW < -IDLE_W && soc < 99) f.full = eta(((100 - soc) / 100) * capKwh / (-avgBattW / 1000), 48);
  if (loadW != null && loadW > IDLE_W) f.reserve = eta(usableKwh / (loadW / 1000), 96);
  return f;
}
