import { localized } from "./config";

const uk = {
  savedToday: "Економія за день",
  updated: "Останнє оновлення",
  checkSystem: "Потрібна перевірка показників",
  warning: "Інвертор повідомляє про відхилення",
  viewDetails: "· Докладніше",
  batteryNow: "Акумулятор зараз",
  today: "Сьогодні",
  ofExpected: "від очікуваної генерації",
  producedToday: "Вироблено за день",
  energyUnit: "кВт·год",
  tomorrowForecast: "Прогноз на завтра",
  used: "Споживання",
  bought: "Імпорт",
  discharged: "Розряд",
  savingsInfo: (rate: string | number, exportRevenue: string | number) => `(Споживання − імпорт) × ${rate} грн/кВт·год${exportRevenue}. Від’ємне значення означає додаткові витрати. Тариф можна змінити у вкладці «Увесь час».`,
  revenue: (tariff: string | number) => ` + експорт × ${tariff} грн/кВт·год`,
  savedMonth: "Економія цього місяця",
  costMonth: "Додаткові витрати цього місяця",
  monthInfo: (coverage: string | number, projection: string | number) => `Від початку місяця, за тією ж формулою, що й для доби${coverage}${projection}`,
  monthCoverage: (available: string | number, calendar: string | number) => ` · Дані за ${available} із ${calendar} дн.`,
  projectionHint: " · Прогноз на місяць за середнім попередніх днів",
  monthEstimate: "Прогноз на місяць",
  system: "Система",
  deviceTitle: "Дані інвертора",
  deviceSubtitle: "Інвертор · акумулятор · сповіщення",
  deviceCapacity: (capacity: string | number) => ` · Потужність системи ${capacity} кВт`,
};

export const homeViewCopy = localized({ uk });
