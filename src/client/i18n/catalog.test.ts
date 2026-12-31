import { expect, it } from "vitest";
import { availableLocales } from "../../shared/locales/config";
import { messages, type MessageId } from "./catalog";
import { translate } from "./useI18n";

const parameters = (text: string) =>
  [...new Set(Array.from(text.matchAll(/\{([A-Za-z]\w*)(?:,|\})/g), ([, name]) => name))].sort();

it("has every message in every language, with the same parameters", () => {
  const keys = Object.keys(messages.uk).sort();
  for (const locale of availableLocales) {
    expect(Object.keys(messages[locale]).sort()).toEqual(keys);
    for (const id of keys as MessageId[])
      expect({ locale, id, parameters: parameters(messages[locale][id]) }).toEqual({
        locale,
        id,
        parameters: parameters(messages.uk[id]),
      });
  }
});

it("renders every precompiled message", () => {
  for (const locale of availableLocales)
    for (const id of Object.keys(messages.uk) as MessageId[]) {
      const values = Object.fromEntries(parameters(messages.uk[id]).map((name) => [name, 2]));
      expect({ locale, id, empty: translate(locale, id, values) === "" }).toEqual({ locale, id, empty: false });
    }
});

it("chooses the plural form of the language", () => {
  expect(translate("uk", "alarm.activeCount", { count: 3 })).toBe("3 активні");
  expect(translate("uk", "alarm.activeCount", { count: 5 })).toBe("5 активних");
  expect(translate("en", "alarm.recentCount", { count: 1 })).toBe("1 resolved alert in the last 7 days");
});
