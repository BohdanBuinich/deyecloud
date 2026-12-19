import { localized } from "./config";

const uk = {
  uvLow: "Низький",
  uvModerate: "Помірний",
  uvHigh: "Високий",
  uvVeryHigh: "Дуже високий",
  uvExtreme: "Надзвичайний",
  description: (condition: string | number, temp: string | number) => `${condition}, ${temp} °C`,
  location: "Погода біля станції",
  timeSuffix: "",
  high: "Макс.",
  low: "° · Мін.",
  feels: "· Відчувається як",
  humidity: "Вологість",
  wind: "Вітер",
  windUnit: "км/год",
  rain: "Опади",
  rainUnit: "мм",
  night: "Ніч · сонячної генерації немає",
  waitingForSun: "Схід сонця",
  sunriseTime: (time: string | number) => `${time}`,
  tomorrow: "завтра",
  sunshine: "Сонячний потенціал ·",
};

export const weatherHeroCopy = localized({ uk });
