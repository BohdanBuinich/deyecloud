import { localized } from "./config";

const uk = {
  minutes: (minutes: string | number) => `${minutes} хв`,
  hours: (hours: string | number, minutes: string | number) => `${hours} год${minutes}`,
  remainingMinutes: (minutes: string | number) => ` ${minutes} хв`,
  nightDischarge: "Споживання від акумулятора за низької сонячної генерації",
  solarDeficit: (solar: string | number, load: string | number) => `Сонячна генерація ${solar} · навантаження ${load}`,
  solarSurplus: (solar: string | number, load: string | number) => `Сонячна генерація ${solar} · навантаження ${load}`,
  cutoff: (percent: string | number) => `Поточний заряд досяг порогу розряду ${percent}%`,
  batteryFull: "Акумулятор заряджено",
  neutral: "Заряд і розряд відсутні",
  discharging: "Розряджається",
  charging: "Заряджається",
  full: "Заряджено",
  idle: "У режимі очікування",
  throughMorning: "Орієнтовно до ранку",
  dischargeUntil: (time: string | number) => `Орієнтовно до ${time}`,
  fullAt: (time: string | number) => `Повний заряд близько ${time}`,
  durationWithEnergy: (duration: string | number, energy: string | number) => `Ще ${duration} · залишок ${energy} кВт·год`,
  duration: (duration: string | number) => `Ще ${duration}`,
  unknownCharge: "Даних про заряд немає",
  charge: (percent: string | number) => `Заряд акумулятора ${percent}%`,
  observedAt: "Дані за",
  timeSuffix: "",
  cutoffHint: (percent: string | number) => ` · Поріг розряду ${percent}%`,
  capacity: (energy: string | number) => ` · Ємність ${energy} кВт·год`,
};

export const batteryNowCopy = localized({ uk });
