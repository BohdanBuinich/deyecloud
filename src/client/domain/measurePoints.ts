/* Every measure point under a readable name, in groups, for the operator's full list. */
import type { DeviceData } from "../../shared/contract";
import { APP_LOCALE } from "../../shared/locales/config";
import { channelOf } from "../../shared/measures";
import { deviceCatalog, deviceUnits, type DeviceLabel } from "../i18n/device";

export interface DGroup {
  id: string;
  title: string;
  items: DeviceData[];
}

const LABEL: Partial<Record<string, DeviceLabel>> = {
  RatedPower: "ratedPower",
  TotalSolarPower: "solarPower",
  ACVoltageRUA: "acL1Voltage",
  ACVoltageSVB: "acL2Voltage",
  ACVoltageTWC: "acL3Voltage",
  ACCurrentRUA: "acL1Current",
  ACCurrentSVB: "acL2Current",
  ACCurrentTWC: "acL3Current",
  ACOutputFrequencyR: "acFrequency",
  TotalInverterOutputPower: "totalOutput",
  TotalActiveProduction: "totalProduction",
  DailyActiveProduction: "dailyProduction",
  TotalExternalCTPower: "totalCT",
  GridFrequency: "gridFrequency",
  TotalGridPower: "totalGridPower",
  DailyGridFeedIn: "dailyExport",
  DailyEnergyPurchased: "dailyImport",
  TotalEnergyBuy: "totalImport",
  TotalEnergySell: "totalExport",
  TotalConsumptionPower: "totalLoadPower",
  TotalConsumptionApparentPower: "apparentPower",
  DailyConsumption: "dailyUse",
  TotalConsumption: "totalUse",
  LoadFrequency: "loadFrequency",
  BatteryVoltage: "batteryVoltage",
  BatteryPower: "batteryPower",
  SOC: "charge",
  TotalChargeEnergy: "totalCharge",
  TotalDischargeEnergy: "totalDischarge",
  DailyChargingEnergy: "dailyCharge",
  DailyDischargingEnergy: "dailyDischarge",
  BatteryRatedCapacity: "batteryCapacity",
  BatteryCurrent: "batteryCurrent",
  BatteryTotalCurrent: "totalBatteryCurrent",
  BMSSOC: "bmsCharge",
  BMSVoltage: "bmsVoltage",
  BMSCurrent: "bmsCurrent",
  BMSChargeVoltage: "bmsChargeVoltage",
  BMSDisChargeVoltage: "bmsDischargeVoltage",
  "Temperature- Battery": "batteryTemperature",
  "AC Temperature": "inverterTemperature",
  GeneratorActivePower: "generatorPower",
  TotalGeneratorPower: "totalGeneratorPower",
  TotalGeneratorProduction: "totalGeneratorProduction",
  UPSLoadPower: "upsPower",
};

const GROUPS: { id: string; title: DeviceLabel; test: RegExp }[] = [
  { id: "pv", title: "solar", test: /PV[1-4]|SolarPower|^RatedPower$/ },
  { id: "ac", title: "ac", test: /^AC|InverterOutputPower|ActiveProduction/ },
  { id: "grid", title: "grid", test: /Grid|ExternalCT|Energy(Purchased|Buy|Sell)|FeedIn/ },
  { id: "load", title: "load", test: /Load|Consumption/ },
  { id: "batt", title: "battery", test: /Battery|^SOC$|BMS|Charge|Discharge|Temperature/ },
  { id: "gen", title: "generator", test: /Gen/ },
  { id: "other", title: "other", test: /.*/ },
];

/** Points that come in several, named by the number or letter in the key. A battery channel is
 *  a DC input, which can feed several packs; a model with a third one needs no change. */
const NUMBERED: [RegExp, DeviceLabel][] = [
  [/^DCVoltagePV([1-4])$/, "pvVoltage"],
  [/^DCCurrentPV([1-4])$/, "pvCurrent"],
  [/^DCPowerPV([1-4])$/, "pvPower"],
  [/^InverterOutputPowerL([1-3])$/, "phaseOutput"],
  [/^GridVoltageL([1-3])$/, "gridVoltage"],
  [/^GridCurrentL([1-3])$/, "gridCurrent"],
  [/^GridPowerL([1-3])$/, "gridPower"],
  [/^ExternalCT([1-3])Power$/, "ct"],
  [/^LoadVoltageL([1-3])$/, "loadVoltage"],
  [/^LoadPowerL([1-3])$/, "loadPower"],
  [/^LoadPhasePower([ABC])$/, "phaseLoad"],
  [/^GenPowerL([1-3])$/, "generatorPhasePower"],
  [/^GenVoltageL([1-3])$/, "generatorPhaseVoltage"],
  [/^BatteryCurrent(\d+)$/, "channelCurrent"],
  [/^BatteryVoltage(\d+)$/, "channelVoltage"],
  [/^BatteryPower(\d+)$/, "channelPower"],
  [/^BatterySOC(\d+)$/, "channelSoc"],
  [/^BatteryTemperature(\d+)$/, "channelTemperature"],
];

/** A point's name; one without a name here is shown under its Deye key. */
function nameOf(key: string, copy: Record<DeviceLabel, string>): string {
  const label = Object.hasOwn(LABEL, key) ? LABEL[key] : undefined;
  if (label) return copy[label];
  for (const [pattern, numbered] of NUMBERED) {
    const number = pattern.exec(key)?.[1];
    if (number) return copy[numbered].replace("#", number);
  }
  return key;
}

/** The battery channels this inverter reports, sorted. */
export function batteryChannels(dataList: DeviceData[]): number[] {
  return [...new Set(dataList.flatMap(({ key }) => channelOf(key) ?? []))].sort((a, b) => a - b);
}

export function groupDevice(dataList: DeviceData[], locale = APP_LOCALE): DGroup[] {
  const copy = deviceCatalog[locale];
  const groups: DGroup[] = GROUPS.map((g) => ({ id: g.id, title: copy[g.title], items: [] }));
  for (const d of dataList) {
    const unit = d.unit && Object.hasOwn(deviceUnits[locale], d.unit) ? deviceUnits[locale][d.unit] : d.unit;
    const item: DeviceData = { ...d, key: nameOf(d.key, copy), unit };
    const g = GROUPS.find((x) => x.test.test(d.key))!;
    groups.find((x) => x.id === g.id)!.items.push(item);
  }
  return groups.filter((g) => g.items.length > 0);
}

export function inverterType(type: string, locale = APP_LOCALE): string {
  const copy = deviceCatalog[locale];
  if (/three[-_ ]phase/i.test(type)) return copy.threePhase;
  if (/hybrid/i.test(type)) return copy.hybrid;
  return !type || type === "INVERTER" ? copy.inverter : type;
}
