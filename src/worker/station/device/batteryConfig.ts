/* The inverter's battery settings, as Deye last gave them. */
import type { BatteryConfig } from "../../deye/inverter";
import type { Sql } from "../storage/sql";

export function storeBatteryConfig(sql: Sql, sn: string, config: BatteryConfig, now: number): void {
  sql.run("INSERT INTO device (sn, config, config_at) VALUES (?, ?, ?) ON CONFLICT(sn) DO UPDATE SET config = excluded.config, config_at = excluded.config_at",
    sn, JSON.stringify(config), now);
}

export function readBatteryConfig(sql: Sql): BatteryConfig | null {
  const row = sql.one<{ config: string }>("SELECT config FROM device WHERE config IS NOT NULL ORDER BY config_at DESC LIMIT 1");
  return row && JSON.parse(row.config) as BatteryConfig;
}
