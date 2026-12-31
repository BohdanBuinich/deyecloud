const uk = {
  phaseImbalance: (percent: string | number) => `Нерівномірне навантаження фаз (${percent}%)`,
  highestPhase: (phase: string | number, watts: string | number, percent: string | number) =>
    `Найбільше навантаження на фазі ${phase}: ${watts} Вт (${percent}% сумарного навантаження)`,
  lowestPhase: (watts: string | number) => ` · Найменше навантаження ${watts} Вт`,
  phaseLoad: (phase: string | number, watts: string | number) => `Фаза ${phase}: ${watts} Вт`,
  unevenLoadDetail:
    "Значний перекіс навантаження може збільшувати нагрівання кабелів і захисних апаратів навантаженої фази. Розподіл навантажень може перевірити електрик.",
  batteryChannel: (channel: string | number, amps: string | number) => `Канал ${channel}: ${amps} А`,
  idleChannels: (channels: string | number) => `Канали батареї з майже нульовим струмом: ${channels}`,
  channelDetail: (measurements: string | number, amps: string | number) =>
    `${measurements} (найбільший струм за модулем ${amps} А)`,
  idleChannelCauses:
    "Можливі причини — розімкнений вимикач, поганий контакт, спрацювання BMS або різниця напруг між каналами.",
  idleChannelEffects: "Нерівномірний струм може зменшувати доступну ємність і прискорювати зношення активних батарей.",
  highLoad: (percent: string | number) => `Навантаження інвертора ${percent}% номіналу`,
  highLoadDetail: (output: string | number, rated: string | number) =>
    `Вихідна потужність ${output} Вт із номінальних ${rated} Вт`,
  gridVoltageOutOfRange: "Напруга мережі поза заданим діапазоном",
  gridVoltageRange: (min: string | number, max: string | number, nominal: string | number, percent: string | number) =>
    ` · Діапазон ${min}–${max} В (номінал ${nominal} В ±${percent}%)`,
  repeatedVoltage: "Якщо відхилення повторюється, перевірте показники з оператором мережі.",
  voltageSpread: (percent: string | number) => `Значна різниця напруг між фазами (${percent}%)`,
  voltageSpreadDetail:
    "Причиною можуть бути нерівномірне навантаження, поганий контакт нейтралі або відхилення на стороні мережі.",
  gridFrequency: (hertz: string | number) => `Частота мережі поза діапазоном: ${hertz} Гц`,
  frequencyRange: (nominal: string | number, tolerance: string | number) =>
    `Заданий номінал ${nominal} Гц (допуск ±${tolerance} Гц). При тривалому відхиленні інвертор може від’єднатися від мережі.`,
  hotInverter: (temp: string | number) => `Висока температура інвертора: ${temp} °C`,
  criticalInverter: "Інвертор може знизити потужність. Варто перевірити вентиляцію й роботу вентиляторів.",
  warmInverter: "Варто перевірити вентиляцію навколо інвертора.",
  batteryTemperature: (temp: string | number) => `Температура батареї поза діапазоном: ${temp} °C`,
  hotBattery: "За високої температури BMS може обмежити заряд або розряд.",
  coldBattery: "Низька температура може обмежувати заряджання літієвої батареї.",
  unevenSolar: (percent: string | number) => `Генерація PV-стрингів різниться (${percent}%)`,
  weakStrings: (strings: string | number) => ` · Менша генерація на ${strings}`,
  weakStringsDetail: "Можливі причини — затінення, забруднення панелей або різна кількість панелей у стрингах.",
};

const en: typeof uk = {
  phaseImbalance: (percent) => `Uneven phase load (${percent}%)`,
  highestPhase: (phase, watts, percent) => `Phase ${phase} has the highest load: ${watts} W (${percent}% of total)`,
  lowestPhase: (watts) => ` · Lowest load: ${watts} W`,
  phaseLoad: (phase, watts) => `Phase ${phase}: ${watts} W`,
  unevenLoadDetail:
    "Uneven loads can heat cables and protection devices. An electrician can check the load distribution.",
  batteryChannel: (channel, amps) => `Channel ${channel}: ${amps} A`,
  idleChannels: (channels) => `Battery channels with near-zero current: ${channels}`,
  channelDetail: (measurements, amps) => `${measurements} (highest current magnitude: ${amps} A)`,
  idleChannelCauses:
    "Possible causes include an open switch, poor connection, BMS protection, or a voltage difference between channels.",
  idleChannelEffects: "Uneven current can reduce usable capacity and increase wear on active batteries.",
  highLoad: (percent) => `Inverter load is ${percent}% of rated power`,
  highLoadDetail: (output, rated) => `Output: ${output} W of ${rated} W rated`,
  gridVoltageOutOfRange: "Grid voltage outside the configured range",
  gridVoltageRange: (min, max, nominal, percent) => ` · Range ${min}–${max} V (${nominal} V nominal, ±${percent}%)`,
  repeatedVoltage: "If this recurs, check the readings with the grid operator.",
  voltageSpread: (percent) => `Large voltage difference between phases (${percent}%)`,
  voltageSpreadDetail: "Possible causes include uneven load, a poor neutral connection, or deviations on the grid.",
  gridFrequency: (hertz) => `Grid frequency out of range: ${hertz} Hz`,
  frequencyRange: (nominal, tolerance) =>
    `Nominal frequency ${nominal} Hz (±${tolerance} Hz). Sustained deviations may cause the inverter to disconnect.`,
  hotInverter: (temp) => `High inverter temperature: ${temp} °C`,
  criticalInverter: "The inverter may reduce output. Check ventilation and fans.",
  warmInverter: "Check the ventilation around the inverter.",
  batteryTemperature: (temp) => `Battery temperature out of range: ${temp} °C`,
  hotBattery: "The BMS may limit charging or discharging at high temperatures.",
  coldBattery: "Low temperatures may limit lithium battery charging.",
  unevenSolar: (percent) => `Uneven PV string output (${percent}%)`,
  weakStrings: (strings) => ` · Lower output on ${strings}`,
  weakStringsDetail: "Possible causes include shading, dirt, or different numbers of panels per string.",
};

export const diagnosticsCatalog = { uk, en };
