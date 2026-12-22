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

export function deyeAlarmLabel(name: string, locale = APP_LOCALE): string {
  const names: Record<string, string> = localized({ uk, en }, locale);
  const code = name.match(/^([FW]\d{2})\b/i)?.[1].toUpperCase();
  return code && names[code] ? `${name} · ${names[code]}` : name;
}
