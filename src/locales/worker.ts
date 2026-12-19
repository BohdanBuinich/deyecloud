import { localized } from "./config";

const uk = {
  weatherNeedsCoordinates: "Погода недоступна. Для станції потрібні координати.",
  weatherUnavailable: "Погода недоступна",
  alertHours: (hours: number) => `${hours} год`,
  alertMinutes: (minutes: number) => `${minutes} хв`,
  alertPollFailed: "Не вдалося отримати дані Deye",
  alertPollDetail: (ticks: number, error: string) => `Невдалі спроби поспіль: ${ticks} · ${error}`,
  alertOffline: "Інвертор поза мережею",
  alertOfflineDetail: (reason: string, ticks: number) => `${reason} · Кількість перевірок поспіль: ${ticks}`,
  alertNoProduction: "За ясної погоди немає генерації",
  alertNoProductionDetail: (power: number, start: string, end: string, ticks: number) =>
    `Генерація ${power} Вт у період активного сонця (${start}–${end}, без першої й останньої години) · Перевірок поспіль: ${ticks}`,
  alertGridOut: "Зникло живлення з мережі",
  alertGridDetail: (volts: string, watts: number) => `Напруга мережі ${volts} В · Навантаження ${watts} Вт`,
  alertCharge: (minimum: number) => `Заряд акумулятора нижче ${minimum}%`,
  alertDeviceTitle: (kind: string, name: string) => `${kind} інвертора: ${name}`,
  alertDeviceDetail: (time: string, impactsOperation: boolean) => `Початок о ${time}${impactsOperation ? " · Впливає на роботу" : ""}`,
  alertHeuristic: "За результатами аналізу показників; це не сповіщення від Deye",
  alertOngoing: (time: string, duration: string) => `Триває з ${time} (${duration})`,
  alertRecovered: (title: string, duration: string) => `Відновлено: ${title} (тривалість ${duration})`,
  offline: "Deye повідомляє, що інвертор офлайн",
  delayed: (minutes: number) => `Останні показники з інвертора отримано ${minutes} хв тому`,
  deviceAlarm: "Deye повідомляє про попередження інвертора",
  deviceAlarmDetails: "Deye повідомляє про попередження інвертора. Деталі доступні в Deye Cloud",
  fault: "Помилка",
  warning: "Попередження",
  hidden: "(Увійдіть, щоб переглянути подробиці)",
  health: (age: number | null, count: number, healthy: boolean) => `Запис у базу ${age} хв тому · ${count.toLocaleString("uk-UA")} записів · ${healthy ? "збір працює" : "збір призупинено"}`,
  frozen: (iso: string) => `Інвертор не надсилає нових даних з ${iso}`,
  lastError: "Остання помилка",
  loginError: (fails: number, message: string | null | undefined) => `Невдалі спроби входу в Deye (${fails}): ${message ?? "—"}`,
  noData: "Даних від інвертора ще немає",
  alertTest: "🔔 Тестове сповіщення від «Монітор Deye»",
};

export const workerCopy = localized({ uk });
