/** How often the station reads Deye. Deye publishes a reading about every three minutes,
    a quarter of them sooner (measured: 73 % at 3 min, 25 % at 1–2 min), so reading every
    minute sees each one within a minute. */
export const POLL_S = 60;
export const SAMPLES_RETENTION_DAYS = 90;
export const DEVICE_RETENTION_DAYS = 180;
/** Inverter history (every measure point) is stored this often. */
export const TREND_EVERY_S = 15 * 60;
export const INVENTORY_TTL_S = 3600;
export const ALARMS_TTL_S = 5 * 60;
export const ENERGY_TTL_S = 5 * 60;
/** Alarms are read over this window, so a long-running fault stays known. */
export const ALARM_LOOKBACK_S = 180 * 86_400;
