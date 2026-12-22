const uk = {
  app: {
    name: "Живлення будинку",
    shortName: "Живлення",
    description: "Чи є світло, скільки протримає батарея і як живився будинок",
  },
  notOpened: {
    title: "Не вдалося відкрити",
    text: "Перевірте інтернет і спробуйте ще раз.",
    retry: "Спробувати ще раз",
  },
};

const en: typeof uk = {
  app: {
    name: "Building Power",
    shortName: "Power",
    description: "Check the grid, battery runtime, and the building's power history",
  },
  notOpened: {
    title: "The app did not open",
    text: "Check the internet and try again.",
    retry: "Try again",
  },
};

export const shellCatalog = { uk, en };
