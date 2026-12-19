/* Operator settings: battery capacity override, the low-charge alert level, the grid tariff. */
import type { Sql } from "./sql";

export interface Settings { capKwh: number | null; lowSoc: number; rate: number | null }
const DEFAULT_LOW_SOC = 20;

export function readSettings(sql: Sql): Settings {
  const r = sql.one<{ cap_kwh: number | null; low_soc: number; rate: number | null }>("SELECT cap_kwh, low_soc, rate FROM settings")!;
  return { capKwh: r.cap_kwh, lowSoc: r.low_soc ?? DEFAULT_LOW_SOC, rate: r.rate };
}

export function updateSettings(sql: Sql, body: Record<string, unknown>) {
  const errors: Record<string, string> = {};
  const field = (k: string, lo: number, hi: number, int = false) => {
    const v = body[k];
    if (v == null || v === "") return null;
    const n = Number(v);
    if (!Number.isFinite(n) || n < lo || n > hi || (int && !Number.isInteger(n))) { errors[k] = `${lo}–${hi}`; return null; }
    return n;
  };
  const next: Settings = { capKwh: field("capKwh", 1, 200), lowSoc: field("lowSoc", 5, 60, true) ?? DEFAULT_LOW_SOC, rate: field("rate", 0, 100) };
  if (Object.keys(errors).length) return { ok: false as const, errors };
  sql.run("UPDATE settings SET cap_kwh = ?, low_soc = ?, rate = ?", next.capKwh, next.lowSoc, next.rate);
  return { ok: true as const, settings: next };
}
