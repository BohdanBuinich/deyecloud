import { createIntl } from "react-intl";
import { expect, it } from "vitest";
import { availableLocales, localeSettings } from "../../../shared/locales/config";
import { messages, type MessageId } from "../catalog";

it("renders every translation with the same interpolation parameters", () => {
  const keys = Object.keys(messages.uk) as MessageId[];
  const parameters = (text: string) => [...new Set(Array.from(text.matchAll(/\{([A-Za-z]\w*)(?:,|\})/g), ([, name]) => name))].sort();
  for (const locale of availableLocales) {
    const intl = createIntl({ locale: localeSettings[locale].intl, messages: messages[locale], onError: (error) => { throw error; } });
    for (const id of keys) {
      const names = parameters(messages[locale][id]);
      expect(names, `${locale}: ${id}`).toEqual(parameters(messages.uk[id]));
      const rendered = intl.formatMessage({ id }, Object.fromEntries(names.map((name) => [name, 2])));
      expect(rendered.length, `${locale}: ${id}`).toBeGreaterThan(0);
    }
  }
});
