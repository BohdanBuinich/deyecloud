import { localized } from "./config";

const uk = {
  title: "Точність прогнозу генерації",
  explanation: (count: string | number, learned: string | number) => `Порівнюємо вечірній прогноз генерації на завтра з фактом за останні ${count} дн. Точність дорівнює 100% мінус сумарна абсолютна похибка, поділена на фактичну генерацію. Дні з пропусками вимірювань удень виключаються. Модель уточнює вплив хмарності за даними станції (враховано ${learned} дн.).`,
  meanError: "Середня похибка",
  dailyEnergy: "кВт·год/день",
  bias: "Тенденція",
  overestimated: "завищення",
  underestimated: "заниження",
  energyUnit: "кВт·год",
  accuracy: (score: string | number) => `Точність ${score}%`,
  measuredFrom: "Період оцінки",
  recentDays: "останніх дн.",
  actualProduced: "Фактична генерація",
  predicted: "Прогноз",
  actual: "Факт",
  forecast: "· Прогноз",
  accurate: "Збігається",
  over: (amount: string | number) => `Завищено на ${amount}`,
  under: (amount: string | number) => `Занижено на ${amount}`,
};

export const forecastAccuracyCopy = localized({ uk });
