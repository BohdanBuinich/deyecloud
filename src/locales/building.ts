import { localized } from "./config";

const uk = {
  battery: "Заряд акумулятора",
  reportedCharge: "Останній відомий заряд",
  unknownCharge: "Даних про заряд немає",
  charging: "Заряджається",
  discharging: "Розряджається",
  stale: "Дані застаріли",
  unavailable: "Актуальні дані недоступні",
  loading: "Завантажуємо дані Deye",
  observation: (time: string) => `Вимірювання Deye · ${time} за Києвом`,
  load: "Загальне навантаження на інвертор",
  details: "Дані інвертора",
};

export const buildingCopy = localized({ uk });
