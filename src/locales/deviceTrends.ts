import { localized } from "./config";

const uk = {
  minCharge: (percent: string | number, date: string | number, time: string | number) => `Найнижчий заряд ${percent}% (${date}${time})`,
  maxBattery: (temp: string | number) => `Найвища температура акумулятора ${temp} °C`,
  maxInverter: (temp: string | number) => `Найвища температура інвертора ${temp} °C`,
  pvShares: (shares: string | number) => `Частки генерації за PV-стрингами ${shares}`,
  unequalShares: " · Значна різниця між стрингами. Варто перевірити затінення та з’єднання кабелів",
  minGrid: (volts: string | number) => `Найнижча напруга мережі ${volts} В`,
  title: "Динаміка показників інвертора",
  subtitle: (days: string | number) => `Вимірювання кожні 15 хв · за ${days} дн.`,
  last24h: "24 год",
  days: (days: string | number) => `${days} дн.`,
  error: "Не вдалося завантажити динаміку",
  summary: "Підсумок за період",
  charge: "Заряд акумулятора (SOC)",
  temperature: "Температура",
  temperatureLegend: "Акумулятор (суцільна лінія) · інвертор (пунктир)",
  batteryVoltage: "Напруга акумулятора",
  solarPower: "Потужність PV-стрингів",
  pv1: "PV1 (суцільна)",
  pv2: " · PV2 (пунктир)",
  gridVoltage: "Напруга мережі",
};

export const deviceTrendsCopy = localized({ uk });
