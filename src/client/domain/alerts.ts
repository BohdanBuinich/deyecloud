/* Inverter alerts in one shape: Deye's own alarm log plus our diagnostics. */
import type { Device } from "../api/endpoints";
import type { DeyeAlert } from "../../shared/deviceTypes";
import { deyeAlarmLabel } from "../../shared/device";
import { analyzeDevice } from "../../shared/diagnostics";
import { APP_LOCALE, type AppLocale } from "../../shared/locales/config";

export type Severity = "fault" | "warn" | "info" | "done";
export interface AlertItem {
  id: string;
  sev: Severity;
  code?: string;          // F58, W03 …
  source: "deye" | "diagnostics";
  title: string;
  start: number | null;
  end: number | null;
  detail?: string;
}

export const isActiveAlert = ({ sev }: AlertItem) => sev === "fault" || sev === "warn";

/** "F58 BMS communication fault" → code F58 and the Ukrainian title when known. */
export function splitAlarm(name: string, locale = APP_LOCALE): { code?: string; title: string } {
  const label = deyeAlarmLabel(name, locale);
  const code = name.match(/^([FW]\d{2})\b/i)?.[1].toUpperCase();
  const title = label.includes(" · ") ? label.split(" · ").slice(1).join(" · ") : name.replace(/^[FW]\d{2}\b\s*[-:·]?\s*/i, "") || name;
  return { code, title };
}

const fromDeye = (a: DeyeAlert, sev: Severity, locale: AppLocale): AlertItem => ({ id: a.alertId, sev, source: "deye", ...splitAlarm(a.name, locale), start: a.start || null, end: a.end });

/** Active Deye alarms first (faults before warnings, newest first), then our own
 *  diagnostic notes. */
export function activeAlerts(dev: Device, locale = APP_LOCALE): AlertItem[] {
  const deye = (dev.alarms?.active ?? []).map((a) => fromDeye(a, a.level >= 2 ? "fault" : "warn", locale));
  deye.sort((a, b) => (a.sev === b.sev ? (b.start ?? 0) - (a.start ?? 0) : a.sev === "fault" ? -1 : 1));
  const diag = analyzeDevice(dev.dataList, dev.gridNominal ?? {}, { activeBatteryChannels: dev.battChannelsActive }, locale)
    .flatMap((i, k): AlertItem[] => i.tone === "warn" || i.tone === "info" ? [{
      id: `d${k}`, sev: i.tone, source: "diagnostics", title: i.title,
      start: null, end: null, detail: [i.detail, ...(i.sub ?? [])].filter(Boolean).join(" "),
    }] : []);
  return [...deye, ...diag];
}

/** Alarms of the last 7 days that have ended. */
export const endedAlerts = (dev: Device, locale = APP_LOCALE): AlertItem[] =>
  (dev.alarms?.recent ?? []).filter((a) => a.end != null).map((a) => fromDeye(a, "done", locale));
