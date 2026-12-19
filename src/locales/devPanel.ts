import { localized } from "./config";

const uk = {
  activeScenario: (name: string | number) => `Тест: ${name}`,
  test: "Тест",
  title: "Сценарії для перевірки інтерфейсу",
  explanation: "Тут можна підставити тестові показники для перевірки відображення. У звичайному режимі показано дані Deye.",
  realData: "Дані Deye",
  installBanner: "Показати пропозицію встановлення",
  exit: "Вийти з режиму тестування",
  exitHint: "Повернутися до звичайного інтерфейсу",
};

export const devPanelCopy = localized({ uk });
