/* The operator's settings, one row. */
import { DEFAULT_CUTOFF_SOC, type Settings, type Status } from "../../shared/contract";
import type { Sql } from "./storage/sql";

export const readSettings = (sql: Sql): Settings =>
  sql.one<Settings>("SELECT cap_kwh AS capKwh, low_soc AS lowSoc, cutoff_soc AS cutoffSoc, rate FROM settings")!;

export function saveSettings(sql: Sql, { capKwh, lowSoc, cutoffSoc, rate }: Settings): void {
  sql.run("UPDATE settings SET cap_kwh = ?, low_soc = ?, cutoff_soc = ?, rate = ?", capKwh, lowSoc, cutoffSoc, rate);
}

/** Deye's shutdown level above this is not one an inverter would use. */
const MAX_DEYE_CUTOFF = 60;

/** The charge the inverter shuts down at: Deye's battery settings when this account may
 *  read them, else the operator's setting, else DEFAULT_CUTOFF_SOC. */
export function cutoff(deye: number | null, operator: number | null): Pick<Status["battery"], "cutoffSoc" | "cutoffFrom"> {
  if (deye != null && deye >= 0 && deye <= MAX_DEYE_CUTOFF) return { cutoffSoc: deye, cutoffFrom: "deye" };
  if (operator != null) return { cutoffSoc: operator, cutoffFrom: "operator" };
  return { cutoffSoc: DEFAULT_CUTOFF_SOC, cutoffFrom: "default" };
}
