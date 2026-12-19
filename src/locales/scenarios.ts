import { localized } from "./config";

const uk = {
  peak: "День · генерація, експорт і заряд",
  charging: "Сонячно · акумулятор заряджається",
  discharge: "Без сонця · акумулятор розряджається",
  offgrid: "Немає мережі · розряд",
  buy: "Ніч · імпорт із мережі",
  lowBattery: "Низький заряд · 5%",
  fullBattery: "Заряд 100% · експорт",
  fault: "Сповіщення інвертора",
  idle: "Потужність на всіх каналах нульова",
};

export const scenariosCopy = localized({ uk });
