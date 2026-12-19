import { localized } from "./config";

const uk = {
  title: "Здоров’я акумулятора",
  explanation: (latest: string | number, ah: string | number, volts: string | number, device: string | number, days: string | number, available: string | number, samples: string | number, scope: string | number) => `Оцінка за вимірюваннями кожні 5 хв. Під час безперервного розряду ділимо віддану енергію на зниження SOC і перераховуємо на 100%. Показано медіану 10 останніх оцінок (остання ${latest}). SOH порівнює оцінену ємність із номіналом BMS (${ah} А·год × ${volts} В)${device}. Еквівалентні цикли обчислено за відданою енергією та ємністю. Дані за ${days} дн., SOC у ${available} із ${samples} вимірювань${scope}`,
  device: (serial: string | number) => ` (інвертор ${serial})`,
  multiple: (inverters: string | number) => ` · Система має ${inverters} інверторів. Ємність сукупна, SOH окремих батарей недоступний`,
  unknownDevice: " · Прив’язка акумулятора до інвертора невідома. SOH недоступний",
  rated: (kwh: string | number) => ` (номінал ${kwh} кВт·год)`,
  usable: "кВт·год доступно",
  cycles: "Еквівалентні цикли за",
  days: "дн.",
  dailyDepth: "Середня глибина розряду за день",
  minimum: "· Мінімум",
  belowTwenty: "· Нижче 20%",
  capacity: "Ємність",
  decreased: "зменшилася",
  increased: "зросла",
  sinceStart: "від початку періоду",
  byDay: "Оцінена ємність за днями, кВт·год",
};

export const batteryHealthCopy = localized({ uk });
