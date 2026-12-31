/* Inverter alerts in one shape: Deye's own alarm log plus our diagnostics. */
import { isFault, type DeviceSnapshot, type DeyeAlert } from "../../shared/contract";
import { readAlarm } from "../../shared/locales/alarms";
import { APP_LOCALE, type AppLocale } from "../../shared/locales/config";
import { diagnose } from "./diagnostics";

type Severity = "fault" | "warn" | "info" | "done";
export interface AlertItem {
  id: string;
  sev: Severity;
  code?: string; // F58, W03 …
  source: "deye" | "diagnostics";
  title: string;
  start: number | null;
  end: number | null;
  detail?: string;
}

/** The colour of alarms: a fault among them, or warnings only. */
export const alarmTone = (fault: boolean) => (fault ? "low" : "batt");
export const hasFault = (alerts: AlertItem[]) => alerts.some(({ sev }) => sev === "fault");
export const isActiveAlert = ({ sev }: AlertItem) => sev === "fault" || sev === "warn";

function fromDeye(a: DeyeAlert, sev: Severity, locale: AppLocale): AlertItem {
  const { code, title } = readAlarm(a.name, locale);
  return { id: a.alertId, sev, source: "deye", code, title, start: a.start || null, end: a.end };
}

/** Active Deye alarms first (faults before warnings, newest first), then our own
 *  diagnostic notes. */
export function activeAlerts(dev: DeviceSnapshot, locale = APP_LOCALE): AlertItem[] {
  const deye = (dev.alarms?.active ?? []).map((a) => fromDeye(a, isFault(a) ? "fault" : "warn", locale));
  deye.sort((a, b) => (a.sev === b.sev ? (b.start ?? 0) - (a.start ?? 0) : a.sev === "fault" ? -1 : 1));
  const ours = diagnose(dev, locale).map(({ tone, title, detail }, i): AlertItem => ({
    id: `d${i}`,
    sev: tone,
    source: "diagnostics",
    title,
    detail,
    start: null,
    end: null,
  }));
  return [...deye, ...ours];
}

/** Alarms of the last LOG_DAYS that have ended. */
export const endedAlerts = (dev: DeviceSnapshot, locale = APP_LOCALE): AlertItem[] =>
  (dev.alarms?.recent ?? []).filter((a) => a.end != null).map((a) => fromDeye(a, "done", locale));
