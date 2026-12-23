/* The operator's settings, one row. */
import type { Settings } from "../../shared/contract";
import type { Sql } from "./storage/sql";

export const readSettings = (sql: Sql): Settings =>
  sql.one<Settings>("SELECT cap_kwh AS capKwh, low_soc AS lowSoc, cutoff_soc AS cutoffSoc, rate FROM settings")!;

export function saveSettings(sql: Sql, { capKwh, lowSoc, cutoffSoc, rate }: Settings): void {
  sql.run("UPDATE settings SET cap_kwh = ?, low_soc = ?, cutoff_soc = ?, rate = ?", capKwh, lowSoc, cutoffSoc, rate);
}
