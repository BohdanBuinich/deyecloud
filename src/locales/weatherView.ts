import { localized } from "./config";

const uk = {
  unavailable: "Погодні дані тимчасово недоступні",
  forecastTitle: "Прогноз генерації",
  forecastInfo: (capacity: string | number) => `Оцінка за прогнозом сонячного випромінювання та розрахунковою потужністю ${capacity} кВт. За достатньої історії потужність уточнюється за даними станції в ясні дні. Фактична генерація залежить від погоди та роботи системи.`,
  energyUnit: "кВт·год",
  sunTitle: "Сонце й освітленість",
  peakSun: "Години найсильнішого сонячного випромінювання",
  timeSuffix: "",
  peakSunHint: "У ці години очікується найбільша сонячна генерація",
  peakSunHours: "Еквівалент годин повного сонця за день",
  hours: "год",
  daylight: "Тривалість світлового дня",
  hoursShort: "год",
  hourly: "Погодинно",
  hourlyInfo: "Помаранчеве число показує оцінку генерації за годину у кВт·год з урахуванням кута сонця й погоди.",
  now: "Зараз",
  expectedHour: (energy: string | number) => `≈ ${energy} кВт·год`,
  precipitation: (mm: string | number) => `${mm} мм`,
  sunrise: "Схід сонця",
  sunset: "Захід сонця",
  week: "Наступні 7 днів",
  weekInfo: "Помаранчеве число показує прогноз генерації за день у кВт·год. Довжина смуги відображає сонячне випромінювання. Піктограма показує погоду.",
  source: "Джерело:",
  openMeteo: "Open-Meteo",
};

export const weatherViewCopy = localized({ uk });
