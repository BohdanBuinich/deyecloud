/* Deye's inverter alarm codes in words. From the SUN-5–12K-SG04LP3-EU manual, chart 7-1. */
import { APP_LOCALE, localized } from "./config";

const uk = {
  F13: "Зміна режиму роботи інвертора",
  F18: "Надструм на стороні змінного струму",
  F20: "Надструм на стороні постійного струму",
  F23: "Струм витоку на стороні змінного струму",
  F24: "Низький опір ізоляції сонячних панелей",
  F26: "Дисбаланс на шині постійного струму",
  F29: "Помилка CAN-зв’язку між інверторами",
  F35: "Інвертор не виявляє електромережу",
  F41: "Зупинка паралельної системи інверторів",
  F42: "Низька напруга мережі",
  F47: "Висока частота мережі",
  F48: "Низька частота мережі",
  F56: "Низька напруга шини постійного струму",
  F58: "Втрачено зв’язок із BMS",
  F63: "Виявлено електричну дугу",
  F64: "Висока температура радіатора",
};

const en: typeof uk = {
  F13: "Inverter operating mode changed",
  F18: "AC overcurrent",
  F20: "DC overcurrent",
  F23: "AC leakage current",
  F24: "Low solar panel insulation resistance",
  F26: "DC bus imbalance",
  F29: "CAN communication fault between inverters",
  F35: "Grid not detected",
  F41: "Parallel inverter system stopped",
  F42: "Low grid voltage",
  F47: "High grid frequency",
  F48: "Low grid frequency",
  F56: "Low DC bus voltage",
  F58: "BMS communication lost",
  F63: "Electrical arc detected",
  F64: "High heatsink temperature",
};

/** Deye's alarm name in parts: its code, and what it says, in words when the code is known. */
export function readAlarm(name: string, locale = APP_LOCALE): { code?: string; known: boolean; title: string } {
  const [, prefix, text] = /^([FW]\d{2})\b\s*[-:·]?\s*(.*)$/is.exec(name) ?? [];
  if (!prefix) return { known: false, title: name };
  const code = prefix.toUpperCase();
  const title = (localized({ uk, en }, locale) as Partial<Record<string, string>>)[code];
  return { code, known: title != null, title: title ?? (text || name) };
}

/** The whole name, followed by its meaning when the code is known. */
export function deyeAlarmLabel(name: string, locale = APP_LOCALE): string {
  const { known, title } = readAlarm(name, locale);
  return known ? `${name} · ${title}` : name;
}
