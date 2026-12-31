/* A stand-in for the Deye Open API, for local development, the Workers-runtime tests and
   the browser tests. It answers the calls the station makes with one made-up building:
   a three-phase hybrid inverter, a 60 kWh battery, mains off 06:00–08:00 and 18:00–22:00
   Kyiv time (MOCK_OUTAGES changes that), readings published every 3 minutes. Everything
   is a function of time, so any two answers agree.
   It runs under Node and, with its types stripped, as a Worker. */

interface Reading {
  at: number;
  soc: number;
  use: number;
  batt: number;
  grid: number;
  volts: number;
}
type Body = Record<string, string | number | undefined> & { measurePoints?: string[] };

const STEP_S = 180;
const CAP_KWH = 60;
const ZONE = "Europe/Kyiv";
const MOCK_SN = "MOCK000001";
const MOCK_TOKEN = "mock-token";

// Built once: a formatter costs milliseconds to build, and a day of history asks hundreds of times.
const HOUR = new Intl.DateTimeFormat("en-GB", { timeZone: ZONE, hour: "2-digit", hourCycle: "h23" });
const DAY = new Intl.DateTimeFormat("en-CA", { timeZone: ZONE });
const hourAt = (ts: number) => Number(HOUR.format(ts * 1000));
/* Hours without mains, Kyiv time. Under Node, MOCK_OUTAGES replaces them (e.g. "0-3,18-22")
   to see an outage on screen at any hour. */
const OUTAGES = (globalThis.process?.env.MOCK_OUTAGES ?? "6-8,18-22").split(",").map((r) => r.split("-").map(Number));
const offMains = (ts: number) => {
  const h = hourAt(ts);
  return OUTAGES.some(([from, to]) => h >= from && h < to);
};
const loadW = (ts: number) => Math.round(900 + 500 * Math.sin(ts / 5400) + 200 * Math.sin(ts / 700));

/** Battery charge (%) at `ts`, simulated from 24 h before in 3-minute steps. */
function socAt(ts: number): number {
  let soc = 80;
  for (let t = ts - 86_400; t < ts; t += STEP_S) {
    const kwh = offMains(t) ? (-loadW(t) * STEP_S) / 3.6e6 : soc < 100 ? (5000 * STEP_S) / 3.6e6 : 0;
    soc = Math.min(100, Math.max(10, soc + (kwh / CAP_KWH) * 100));
  }
  return Math.round(soc * 10) / 10;
}

/** The reading Deye would publish at `ts`. */
function reading(ts: number): Reading {
  const at = Math.floor(ts / STEP_S) * STEP_S;
  const off = offMains(at),
    soc = socAt(at),
    use = loadW(at);
  // Off mains the battery feeds the building, but its reading, in tens of watts, is a little under the load.
  const batt = off ? Math.floor((use * 0.98) / 10) * 10 : soc < 100 ? -5000 : 0;
  return { at, soc, use, batt, grid: off ? 0 : use - batt, volts: off ? 0 : 230 };
}

const ok = (body: object) => Response.json({ success: true, code: "1000000", msg: "success", ...body });
const refuse = (code: string, msg: string, status = 200) => Response.json({ success: false, code, msg }, { status });
/** The longest range the alarm log takes. */
const ALARM_RANGE_S = 180 * 86_400;

function alertHistory(body: Body, now: number) {
  if (!(Number(body.endTimestamp) - Number(body.startTimestamp) <= ALARM_RANGE_S))
    return refuse("2101006", "within 180 days");
  const day = DAY.format(now * 1000);
  const start = Date.parse(`${day}T17:00:00Z`) / 1000 - 86_400;
  const resolved = {
    alertId: `mock-${start}`,
    deviceSn: MOCK_SN,
    alertName: "F13 Change of working mode",
    alertStartTime: start,
    alertEndTime: start + 180,
    status: 0,
    level: 1,
    impact: 0,
  };
  const inRange = start >= Number(body.startTimestamp) && start <= Number(body.endTimestamp);
  return ok({ total: Number(inRange), stationAlertItems: inRange && (body.page ?? 1) === 1 ? [resolved] : [] });
}

function devicePoints(r: Reading) {
  const p = (key: string, value: string | number, unit = "") => ({ key, value: String(value), unit });
  const phase = (w: number) => Math.round(w / 3);
  return [
    p("RatedPower", 12000, "W"),
    p("SOC", r.soc, "%"),
    p("BMSSOC", r.soc, "%"),
    p("BatteryPower", r.batt, "W"),
    p("BatteryVoltage", 52.4, "V"),
    p("BatteryCurrent", Math.round(r.batt / 52.4), "A"),
    p("BatteryRatedCapacity", 1170, "AH"),
    p("BMSChargeVoltage", 57.6, "V"),
    p("Temperature- Battery", 21, "℃"),
    p("AC Temperature", 38, "℃"),
    p("TotalSolarPower", 0, "W"),
    p("TotalConsumptionPower", r.use, "W"),
    p("TotalGridPower", r.grid, "W"),
    p("GridFrequency", r.volts ? 50 : 0, "Hz"),
    ...[1, 2, 3].flatMap((i) => [
      p(`GridVoltageL${i}`, r.volts ? r.volts + [0, -3, 3][i - 1] : 0, "V"),
      p(`GridPowerL${i}`, phase(r.grid), "W"),
      p(`LoadVoltageL${i}`, 230, "V"),
      p(`LoadPowerL${i}`, phase(r.use), "W"),
      p(`InverterOutputPowerL${i}`, phase(r.use), "W"),
    ]),
    p("DailyConsumption", 18.4, "kWh"),
    p("DailyEnergyPurchased", 14.1, "kWh"),
    p("DailyChargingEnergy", 6.2, "kWh"),
    p("DailyDischargingEnergy", 5.8, "kWh"),
  ];
}

/** The inverter's own past readings, of the points asked for. */
function pastPoints(body: Body, now: number) {
  const from = Number(body.startTimestamp),
    to = Math.min(Number(body.endTimestamp), now),
    asked: unknown = body.measurePoints;
  if (!(to - from <= 5 * 86_400) || !Array.isArray(asked)) return refuse("2101006", "invalid param");
  if (asked.length > 5) return refuse("2101007", "list too long");
  const dataList = [];
  for (let t = Math.ceil(from / STEP_S) * STEP_S; t <= to; t += STEP_S) {
    dataList.push({ time: String(t), itemList: devicePoints(reading(t)).filter(({ key }) => asked.includes(key)) });
  }
  return ok({ dataList });
}

function history(body: Body, now: number) {
  if (!body.startAt || !body.endAt) return refuse("2101006", "invalid param");
  const items = [];
  for (
    let d = new Date(`${body.startAt}T00:00:00Z`);
    d <= new Date(`${body.endAt}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + 1)
  ) {
    if (d.getTime() / 1000 > now) break;
    items.push({
      year: d.getUTCFullYear(),
      month: d.getUTCMonth() + 1,
      day: d.getUTCDate(),
      generationValue: 0,
      consumptionValue: 21.6,
      purchaseValue: 17.2,
      gridValue: 0,
      chargeValue: 7.4,
      dischargeValue: 6.9,
    });
  }
  return ok({ stationDataItems: items });
}

/** Answers one Deye API request. `now` is unix seconds. */
export async function handleDeye(request: Request, now = Math.floor(Date.now() / 1000)): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/v1\.0/, "");
  const body = (request.method === "POST" ? await request.json().catch(() => ({})) : {}) as Body;
  if (path === "/account/token") return ok({ accessToken: MOCK_TOKEN, expiresIn: "5183999" });
  if (request.headers.get("Authorization") !== `Bearer ${MOCK_TOKEN}`) return refuse("2101019", "auth invalid token");
  const r = reading(now);
  switch (path) {
    case "/station/latest":
      return ok({
        lastUpdateTime: r.at,
        generationPower: 0,
        consumptionPower: r.use,
        wirePower: r.grid,
        batteryPower: r.batt,
        batterySOC: r.soc,
      });
    case "/station/device":
      return ok({ total: 1, deviceListItems: [{ deviceSn: MOCK_SN, deviceType: "INVERTER", connectStatus: 1 }] });
    case "/device/latest":
      return ok({
        deviceDataList: [{ deviceSn: MOCK_SN, collectionTime: r.at, deviceState: 1, dataList: devicePoints(r) }],
      });
    case "/device/historyRaw":
      return pastPoints(body, now);
    case "/station/alertList":
      return alertHistory(body, now);
    case "/config/battery":
      return refuse("2101042", "auth no operation permission");
    case "/station/history":
      return history(body, now);
    default:
      return refuse("404", `mock has no ${path}`, 404);
  }
}

/** The mock as a Worker, for the Workers-runtime tests. */
export default { fetch: (request: Request) => handleDeye(request) };
