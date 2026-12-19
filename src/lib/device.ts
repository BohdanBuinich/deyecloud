import { deviceCopy } from "../locales/device";
import type { DeviceData } from "./api";

export interface DGroup { id: string; title: string; items: DeviceData[]; }

// Use the raw Deye key when no localized measure-point label is defined.
const LABEL: Record<string, string> = {
  RatedPower: deviceCopy.ratedPower,
  DCVoltagePV1: deviceCopy.pv1Voltage, DCVoltagePV2: deviceCopy.pv2Voltage, DCVoltagePV3: deviceCopy.pv3Voltage, DCVoltagePV4: deviceCopy.pv4Voltage,
  DCCurrentPV1: deviceCopy.pv1Current, DCCurrentPV2: deviceCopy.pv2Current, DCCurrentPV3: deviceCopy.pv3Current, DCCurrentPV4: deviceCopy.pv4Current,
  DCPowerPV1: deviceCopy.pv1Power, DCPowerPV2: deviceCopy.pv2Power, DCPowerPV3: deviceCopy.pv3Power, DCPowerPV4: deviceCopy.pv4Power,
  TotalSolarPower: deviceCopy.solarPower,
  ACVoltageRUA: deviceCopy.acL1Voltage, ACVoltageSVB: deviceCopy.acL2Voltage, ACVoltageTWC: deviceCopy.acL3Voltage,
  ACCurrentRUA: deviceCopy.acL1Current, ACCurrentSVB: deviceCopy.acL2Current, ACCurrentTWC: deviceCopy.acL3Current,
  ACOutputFrequencyR: deviceCopy.acFrequency,
  InverterOutputPowerL1: deviceCopy.l1Output, InverterOutputPowerL2: deviceCopy.l2Output, InverterOutputPowerL3: deviceCopy.l3Output,
  TotalInverterOutputPower: deviceCopy.totalOutput, TotalActiveProduction: deviceCopy.totalProduction, DailyActiveProduction: deviceCopy.dailyProduction,
  GridVoltageL1: deviceCopy.gridL1Voltage, GridVoltageL2: deviceCopy.gridL2Voltage, GridVoltageL3: deviceCopy.gridL3Voltage,
  GridCurrentL1: deviceCopy.gridL1Current, GridCurrentL2: deviceCopy.gridL2Current, GridCurrentL3: deviceCopy.gridL3Current,
  GridPowerL1: deviceCopy.gridL1Power, GridPowerL2: deviceCopy.gridL2Power, GridPowerL3: deviceCopy.gridL3Power,
  ExternalCT1Power: "CT1", ExternalCT2Power: "CT2", ExternalCT3Power: "CT3", TotalExternalCTPower: deviceCopy.totalCT,
  GridFrequency: deviceCopy.gridFrequency, TotalGridPower: deviceCopy.totalGridPower,
  DailyGridFeedIn: deviceCopy.dailyExport, DailyEnergyPurchased: deviceCopy.dailyImport, TotalEnergyBuy: deviceCopy.totalImport, TotalEnergySell: deviceCopy.totalExport,
  LoadVoltageL1: deviceCopy.loadL1Voltage, LoadVoltageL2: deviceCopy.loadL2Voltage, LoadVoltageL3: deviceCopy.loadL3Voltage,
  LoadPowerL1: deviceCopy.loadL1Power, LoadPowerL2: deviceCopy.loadL2Power, LoadPowerL3: deviceCopy.loadL3Power,
  TotalConsumptionPower: deviceCopy.totalLoadPower, TotalConsumptionApparentPower: deviceCopy.apparentPower,
  DailyConsumption: deviceCopy.dailyUse, TotalConsumption: deviceCopy.totalUse, LoadFrequency: deviceCopy.loadFrequency,
  LoadPhasePowerA: deviceCopy.phaseAPower, LoadPhasePowerB: deviceCopy.phaseBPower, LoadPhasePowerC: deviceCopy.phaseCPower,
  BatteryVoltage: deviceCopy.batteryVoltage, BatteryPower: deviceCopy.batteryPower,
  SOC: deviceCopy.charge, TotalChargeEnergy: deviceCopy.totalCharge, TotalDischargeEnergy: deviceCopy.totalDischarge,
  DailyChargingEnergy: deviceCopy.dailyCharge, DailyDischargingEnergy: deviceCopy.dailyDischarge, BatteryRatedCapacity: deviceCopy.batteryCapacity,
  BatteryTotalCurrent: deviceCopy.totalBatteryCurrent,
  BMSVoltage: deviceCopy.bmsVoltage, BMSCurrent: deviceCopy.bmsCurrent, BMSChargeVoltage: deviceCopy.bmsChargeVoltage,
  BMSDisChargeVoltage: deviceCopy.bmsDischargeVoltage, BMSSOC: "BMS SOC",
  "Temperature- Battery": deviceCopy.batteryTemperature, "AC Temperature": deviceCopy.inverterTemperature,
  GenPowerL1: deviceCopy.generatorL1Power, GenPowerL2: deviceCopy.generatorL2Power, GenPowerL3: deviceCopy.generatorL3Power,
  GenVoltageL1: deviceCopy.generatorL1Voltage, GenVoltageL2: deviceCopy.generatorL2Voltage, GenVoltageL3: deviceCopy.generatorL3Voltage,
  GeneratorActivePower: deviceCopy.generatorPower, TotalGeneratorPower: deviceCopy.totalGeneratorPower, TotalGeneratorProduction: deviceCopy.totalGeneratorProduction,
  UPSLoadPower: deviceCopy.upsPower,
};

const GROUPS: { id: string; title: string; test: RegExp }[] = [
  { id: "pv", title: deviceCopy.solar, test: /PV[1-4]|SolarPower|^RatedPower$/ },
  { id: "ac", title: deviceCopy.ac, test: /^AC|InverterOutputPower|ActiveProduction/ },
  { id: "grid", title: deviceCopy.grid, test: /Grid|ExternalCT|Energy(Purchased|Buy|Sell)|FeedIn/ },
  { id: "load", title: deviceCopy.load, test: /Load|Consumption/ },
  { id: "batt", title: deviceCopy.battery, test: /Battery|^SOC$|BMS|Charge|Discharge|Temperature/ },
  { id: "gen", title: deviceCopy.generator, test: /Gen/ },
  { id: "other", title: deviceCopy.other, test: /.*/ },
];

// Index-suffixed keys (BatteryCurrent1, BatteryCurrent2, …). Label them from the
// index in the key rather than enumerating a fixed set, so a model that reports a
// third channel labels itself with no code change.
//
// These are the inverter's battery *channels* (DC input ports), NOT a count of
// physical packs — one channel can feed several packs wired in parallel, and Deye
// reason; claiming a pack count (or splitting rated capacity between channels)
// would be inventing a number the API never gave us.
const INDEXED: [RegExp, string][] = [
  [/^BatteryCurrent(\d+)$/, deviceCopy.channelCurrent],
  [/^BatteryVoltage(\d+)$/, deviceCopy.channelVoltage],
  [/^BatteryPower(\d+)$/, deviceCopy.channelPower],
  [/^BatterySOC(\d+)$/, deviceCopy.channelSoc],
  [/^BatteryTemperature(\d+)$/, deviceCopy.channelTemperature],
];

export function dynLabel(key: string): string | undefined {
  for (const [re, prefix] of INDEXED) {
    const m = key.match(re);
    if (m) return prefix + m[1];
  }
  return undefined;
}

// Which battery channels this inverter reports, as sorted channel numbers.
// Driven entirely by the measure points Deye returns — never a hardcoded count.
export function batteryChannels(dataList: DeviceData[]): number[] {
  const ns = new Set<number>();
  for (const d of dataList || []) {
    const m = (d.key || "").match(/^BatteryCurrent(\d+)$/);
    if (m) ns.add(Number(m[1]));
  }
  return [...ns].sort((a, b) => a - b);
}

export function groupDevice(dataList: DeviceData[]): DGroup[] {
  const groups: DGroup[] = GROUPS.map((g) => ({ id: g.id, title: g.title, items: [] }));
  for (const d of dataList || []) {
    const item: DeviceData = { ...d, key: LABEL[d.key] || dynLabel(d.key) || d.key };
    const g = GROUPS.find((x) => x.test.test(d.key)) || GROUPS[GROUPS.length - 1];
    groups.find((x) => x.id === g.id)!.items.push(item);
  }
  return groups.filter((g) => g.items.length > 0);
}

export { deyeAlarmLabel } from "../locales/device";

export const inverterType = (t: string) =>
  /three[- ]phase/i.test(t) ? deviceCopy.threePhase : /hybrid/i.test(t) ? deviceCopy.hybrid : t;
