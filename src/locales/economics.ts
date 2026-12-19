import { localized } from "./config";

const uk = {
  money: (amount: string) => `${amount}\u00a0грн`,
  savings: "Економія",
  netCost: "Додаткові витрати",
};

export const economicsCopy = localized({ uk });
