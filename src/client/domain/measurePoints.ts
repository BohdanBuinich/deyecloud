/* Every measure point under a readable name, in groups, for the operator's full list. */
import { deviceCatalog, deviceUnits, type DeviceLabel } from "../i18n/device";
import { APP_LOCALE, type AppLocale } from "../../shared/locales/config";
import type { DeviceData } from "../../shared/contract";

export interface DGroup {
  id: string;
  title: string;
  items: DeviceData[];
}

/** A point without a label here is shown under its Deye key. */
const LABEL: Partial<Record<string, DeviceLabel>> = {
  RatedPower: "ratedPower",
  DCVoltagePV1: "pv1Voltage",
  DCVoltagePV2: "pv2Voltage",
  DCVoltagePV3: "pv3Voltage",
  DCVoltagePV4: "pv4Voltage",
  DCCurrentPV1: "pv1Current",
  DCCurrentPV2: "pv2Current",
  DCCurrentPV3: "pv3Current",
  DCCurrentPV4: "pv4Current",
  DCPowerPV1: "pv1Power",
  DCPowerPV2: "pv2Power",
  DCPowerPV3: "pv3Power",
  DCPowerPV4: "pv4Power",
  TotalSolarPower: "solarPower",
  ACVoltageRUA: "acL1Voltage",
  ACVoltageSVB: "acL2Voltage",
  ACVoltageTWC: "acL3Voltage",
  ACCurrentRUA: "acL1Current",
  ACCurrentSVB: "acL2Current",
  ACCurrentTWC: "acL3Current",
  ACOutputFrequencyR: "acFrequency",
  InverterOutputPowerL1: "l1Output",
  InverterOutputPowerL2: "l2Output",
  InverterOutputPowerL3: "l3Output",
  TotalInverterOutputPower: "totalOutput",
  TotalActiveProduction: "totalProduction",
  DailyActiveProduction: "dailyProduction",
  GridVoltageL1: "gridL1Voltage",
  GridVoltageL2: "gridL2Voltage",
  GridVoltageL3: "gridL3Voltage",
  GridCurrentL1: "gridL1Current",
  GridCurrentL2: "gridL2Current",
  GridCurrentL3: "gridL3Current",
  GridPowerL1: "gridL1Power",
  GridPowerL2: "gridL2Power",
  GridPowerL3: "gridL3Power",
  ExternalCT1Power: "ct1",
  ExternalCT2Power: "ct2",
  ExternalCT3Power: "ct3",
  TotalExternalCTPower: "totalCT",
  GridFrequency: "gridFrequency",
  TotalGridPower: "totalGridPower",
  DailyGridFeedIn: "dailyExport",
  DailyEnergyPurchased: "dailyImport",
  TotalEnergyBuy: "totalImport",
  TotalEnergySell: "totalExport",
  LoadVoltageL1: "loadL1Voltage",
  LoadVoltageL2: "loadL2Voltage",
  LoadVoltageL3: "loadL3Voltage",
  LoadPowerL1: "loadL1Power",
  LoadPowerL2: "loadL2Power",
  LoadPowerL3: "loadL3Power",
  TotalConsumptionPower: "totalLoadPower",
  TotalConsumptionApparentPower: "apparentPower",
  DailyConsumption: "dailyUse",
  TotalConsumption: "totalUse",
  LoadFrequency: "loadFrequency",
  LoadPhasePowerA: "phaseAPower",
  LoadPhasePowerB: "phaseBPower",
  LoadPhasePowerC: "phaseCPower",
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
  GenPowerL1: "generatorL1Power",
  GenPowerL2: "generatorL2Power",
  GenPowerL3: "generatorL3Power",
  GenVoltageL1: "generatorL1Voltage",
  GenVoltageL2: "generatorL2Voltage",
  GenVoltageL3: "generatorL3Voltage",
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

/** Points numbered by battery channel, labelled by the number in the key, so a model with a
 *  third channel needs no change. A channel is a DC input, which can feed several packs. */
const INDEXED: [RegExp, DeviceLabel][] = [
  [/^BatteryCurrent(\d+)$/, "channelCurrent"],
  [/^BatteryVoltage(\d+)$/, "channelVoltage"],
  [/^BatteryPower(\d+)$/, "channelPower"],
  [/^BatterySOC(\d+)$/, "channelSoc"],
  [/^BatteryTemperature(\d+)$/, "channelTemperature"],
];

function dynLabel(key: string, locale: AppLocale): string | undefined {
  for (const [re, prefix] of INDEXED) {
    const m = key.match(re);
    if (m) return deviceCatalog[locale][prefix] + m[1];
  }
  return undefined;
}

/** The battery channels this inverter reports, sorted. */
export function batteryChannels(dataList: DeviceData[]): number[] {
  const ns = new Set<number>();
  for (const d of dataList) {
    const m = d.key.match(/^BatteryCurrent(\d+)$/);
    if (m) ns.add(Number(m[1]));
  }
  return [...ns].sort((a, b) => a - b);
}

export function groupDevice(dataList: DeviceData[], locale = APP_LOCALE): DGroup[] {
  const copy = deviceCatalog[locale];
  const groups: DGroup[] = GROUPS.map((g) => ({ id: g.id, title: copy[g.title], items: [] }));
  for (const d of dataList) {
    const label = Object.hasOwn(LABEL, d.key) ? LABEL[d.key] : undefined;
    const unit = d.unit && Object.hasOwn(deviceUnits[locale], d.unit) ? deviceUnits[locale][d.unit] : d.unit;
    const item: DeviceData = { ...d, key: label ? copy[label] : (dynLabel(d.key, locale) ?? d.key), unit };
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
