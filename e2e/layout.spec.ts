import { expect, test, type Page } from "@playwright/test";
import { en } from "../src/client/i18n/messages.en";
import { uk } from "../src/client/i18n/messages.uk";
import { API } from "../src/shared/api";
import {
  dayPatch,
  NO_FORECAST,
  type DeviceSnapshot,
  type MonthHistory,
  type Status,
  type Sync,
} from "../src/shared/contract";
import { HOUR_S as HOUR, MINUTE_S } from "../src/shared/durations";
import { PHASES, POINT, gridVoltageKey } from "../src/shared/measures";
import type { Sample } from "../src/shared/power";
import { ageSavedReading, signIn, speak, to, toHistory } from "./support/page";

const LOCALES = { uk, en };
const LIVE_SOCKET = to(API.live);

interface StatusChange {
  reading?: Partial<NonNullable<Status["reading"]>>;
  grid: Status["grid"];
  forecast?: Partial<Status["forecast"]>;
  alarms?: Status["alarms"];
}

type Scenario = [name: string, charge: number, status: (now: number) => StatusChange];

const onGrid = { battPower: 0, usePower: 3040, gridPower: 3040, gridV: 230 };
const offGrid = { battPower: 3040, usePower: 3040, gridPower: 0, gridV: 0 };
const charging = { ...onGrid, battPower: -5000, gridPower: 8040 };

function emptyForecast(now: number, fromHours: number, toHours = fromHours) {
  return { empty: { cutoffSoc: 10, from: now + fromHours * HOUR, to: now + toHours * HOUR } };
}

const CHARGING: Scenario = [
  "charging",
  64,
  (now) => ({
    reading: charging,
    grid: { on: true, since: now - 1.6 * HOUR },
    forecast: { full: now + 2 * HOUR, reserveHours: 17.5 },
  }),
];

// Each charge identifies the reading in the UI, so the test can wait for that rendering.
const SCENARIOS: Scenario[] = [
  CHARGING,
  [
    "charging past midnight",
    65,
    (now) => ({
      reading: charging,
      grid: { on: true, since: now - 50 * HOUR },
      forecast: { full: now + 25 * HOUR, reserveHours: 2.4 },
    }),
  ],
  [
    "full",
    100,
    (now) => ({
      grid: { on: true, since: now - 280 * HOUR },
      forecast: { reserveHours: 17.5 },
    }),
  ],
  ["on grid without a forecast", 66, (now) => ({ grid: { on: true, since: now - 5 * HOUR } })],
  [
    "grid and battery",
    67,
    (now) => ({
      reading: { battPower: 1500, gridPower: 1540 },
      grid: { on: true, since: now - 5 * HOUR },
    }),
  ],
  [
    "outage",
    68,
    (now) => ({
      reading: offGrid,
      grid: { on: false, since: now - 4.6 * HOUR },
      forecast: emptyForecast(now, 14.3),
    }),
  ],
  [
    "outage with a range",
    69,
    (now) => ({
      reading: offGrid,
      grid: { on: false, since: now - 4.6 * HOUR },
      forecast: emptyForecast(now, 13.8, 17.7),
    }),
  ],
  [
    "outage with a distant end",
    70,
    (now) => ({
      reading: offGrid,
      grid: { on: false, since: now - 28 * HOUR },
      forecast: emptyForecast(now, 20, 27),
    }),
  ],
  [
    "outage over four days",
    71,
    (now) => ({
      reading: offGrid,
      grid: { on: false, since: now - 4.6 * HOUR },
      forecast: emptyForecast(now, 80, 120),
    }),
  ],
  ["outage without a forecast", 72, () => ({ reading: offGrid, grid: { on: false, since: null } })],
  [
    "low charge",
    14,
    (now) => ({
      reading: offGrid,
      grid: { on: false, since: now - 11 * HOUR },
      forecast: emptyForecast(now, 1.4, 2.6),
    }),
  ],
  [
    "low charge without a forecast",
    13,
    (now) => ({
      reading: offGrid,
      grid: { on: false, since: now - 11 * HOUR },
    }),
  ],
  [
    "inverter fault",
    73,
    (now) => ({
      reading: offGrid,
      grid: { on: false, since: now - HOUR },
      forecast: emptyForecast(now, 5),
      alarms: { count: 1, fault: true },
    }),
  ],
  [
    "grid unknown",
    74,
    () => ({
      reading: { battPower: null, gridPower: null, gridV: null },
      grid: { on: null, since: null },
    }),
  ],
  [
    "offline after grid power",
    75,
    (now) => ({
      reading: { observedAt: now - 3 * HOUR },
      grid: { on: true, since: null },
    }),
  ],
  [
    "offline for days after an outage",
    76,
    (now) => ({
      reading: { ...offGrid, observedAt: now - 60 * HOUR },
      grid: { on: false, since: null },
    }),
  ],
];

test.describe.configure({ mode: "parallel" });

function withScenario(sync: Sync, [, soc, status]: Scenario): Sync {
  const now = sync.serverTime;
  const { reading, grid, forecast, alarms } = status(now);
  return {
    ...sync,
    status: {
      ...sync.status,
      reading: { observedAt: now - 60, ...onGrid, soc, ...reading },
      grid,
      forecast: { ...NO_FORECAST, ...forecast },
      alarms: alarms ?? { count: 0, fault: false },
      lowSoc: 20,
    },
  };
}

async function openNow(page: Page, locale: keyof typeof LOCALES = "uk", whileLoading?: () => Promise<void>) {
  let scenario = CHARGING;
  let sendUpdate: ((next: Scenario) => void) | undefined;
  const initialLoad = Promise.withResolvers<void>();
  if (!whileLoading) initialLoad.resolve();
  await page.routeWebSocket(LIVE_SOCKET, (socket) => {
    socket.connectToServer().onMessage(async (message) => {
      if (typeof message !== "string" || !message.startsWith("{")) return socket.send(message);
      const sync = JSON.parse(message) as Sync;
      if (sync.t !== "sync") return socket.send(message);
      await initialLoad.promise;
      // Keep the month and digit widths stable, including the long "14 груд, 22:20" subtitle.
      const fixed = dayWithOutages(sync);
      socket.send(JSON.stringify(withScenario(fixed, scenario)));
      sendUpdate = (next) => socket.send(JSON.stringify(withScenario({ ...fixed, day: undefined }, next)));
    });
  });

  const messages = LOCALES[locale];
  function expectCharge([, charge]: Scenario) {
    const name = messages["now.charge"].replace("{charge}", String(charge));
    return expect(page.getByRole("img", { name, exact: true })).toBeVisible();
  }

  await page.emulateMedia({ reducedMotion: "reduce" });
  await speak(page, locale);
  await page.goto("/");
  try {
    await whileLoading?.();
  } finally {
    initialLoad.resolve();
  }
  await expectCharge(scenario);
  await expect(page.locator(".chart-box")).toBeVisible();
  await page.evaluate(() => document.fonts.ready);

  return async (next: Scenario) => {
    scenario = next;
    if (!sendUpdate) throw new Error("The station has not sent its first sync");
    sendUpdate(scenario);
    await expectCharge(scenario);
  };
}

for (const width of [320, 1280]) {
  test(`the first reading keeps the hero and power flow in place (${width} px)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    // The address appears above them, so they are placed by the hero and not by the page.
    const positions = async () => {
      const { hero, flow } = await cardPositions(page, ".hero");
      return { heroHeight: hero.height, flowOffset: flow.top };
    };
    let loading: Awaited<ReturnType<typeof positions>> | undefined;
    await openNow(page, "uk", async () => {
      await expect(page.getByRole("progressbar", { name: uk["common.loading"] })).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      loading = await positions();
    });
    expect(await positions()).toEqual(loading);
  });
}

/** The cards of the Now screen, placed from the top of the page or of `origin`. */
async function cardPositions(page: Page, origin = "body") {
  return page.evaluate(async (from) => {
    // Let the browser apply the render and any chart resize before measuring.
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const position = (selector: string) => {
      const { top, height } = document.querySelector(selector)!.getBoundingClientRect();
      return { top: Math.round(top - start), height: Math.round(height) };
    };
    const start = document.querySelector(from)!.getBoundingClientRect().top;
    return {
      hero: position(".hero"),
      flow: position(".flow"),
      today: position(".layout-now > .col:last-child > .card"),
    };
  }, origin);
}

for (const locale of ["uk", "en"] as const) {
  for (const width of [320, 360, 390, 430, 800, 1280]) {
    test(`Now keeps its card positions across power states (${locale}, ${width} px)`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ colorScheme: "light" });
      const show = await openNow(page, locale);
      const baseline = await cardPositions(page);

      for (const colorScheme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme });
        for (const scenario of SCENARIOS) {
          await test.step(`${scenario[0]} in ${colorScheme} mode`, async () => {
            await show(scenario);
            expect(await cardPositions(page)).toEqual(baseline);
          });
        }
      }
    });
  }
}

for (const width of [320, 390, 1280]) {
  test(`Now keeps its card positions with a stale cache and no server (${width} px)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await openNow(page);
    const baseline = await cardPositions(page);

    await ageSavedReading(page, HOUR);
    await page.clock.install();
    await page.routeWebSocket(LIVE_SOCKET, () => {});
    await page.route(to(API.status), (route) => route.abort());
    await page.reload();

    await expect(page.getByRole("heading", { name: uk["now.wasOn"] })).toBeVisible();
    expect(await cardPositions(page)).toEqual(baseline);
    await page.clock.runFor(20_000);
    await expect(page.getByRole("heading", { name: uk["now.offline"] })).toBeVisible();
    await expect(page.locator(".fresh")).toHaveAccessibleDescription(uk["app.offline"]);
    await expect(page.locator(".flow-caption")).toHaveText(uk["now.serverUnavailable"]);
    expect(await cardPositions(page)).toEqual(baseline);
  });
}

for (const width of [320, 360, 390, 400, 430]) {
  test(`the daily chart readout keeps its height between hours (${width} px)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/history");
    await page.getByRole("button", { name: uk["period.previous"] }).click();

    const chart = page.getByRole("slider");
    const readout = page.locator(".readout");
    const height = () => readout.evaluate((element: HTMLElement) => element.offsetHeight);
    // A complete station-local day can have 23, 24, or 25 hours.
    await expect(chart).toHaveAttribute("aria-valuemax", /^(22|23|24)$/);
    const last = Number(await chart.getAttribute("aria-valuemax"));
    await chart.press("Home");
    await expect(chart).toHaveAttribute("aria-valuenow", "0");
    const baseline = await height();

    for (let hour = 1; hour <= last; hour++) {
      await chart.press("ArrowRight");
      await expect(chart).toHaveAttribute("aria-valuenow", String(hour));
      expect(await height(), `readout height at hour ${hour}`).toBe(baseline);
    }
  });
}

for (const locale of ["uk", "en"] as const) {
  for (const width of [320, 360, 390, 430, 1280]) {
    test(`the month readout keeps its height and holds its texts (${locale}, ${width} px)`, async ({ page }) => {
      // Unknown, none, minutes, and the widest: two digits of both hours and minutes.
      const outages = [null, 0, 2, 725];
      await page.route(toHistory("month"), (route) =>
        route.fulfill({
          json: {
            date: "2026-11-01",
            points: outages.map((min, i) => ({
              day: `2026-11-${25 + i}`,
              use: 29,
              buy: 20,
              charge: 0,
              discharge: 9,
              outage_min: min ?? 0,
              known_min: min == null ? 0 : 1440,
            })),
          } satisfies MonthHistory,
        }),
      );
      await page.setViewportSize({ width, height: 900 });
      await speak(page, locale);
      await page.goto("/history/month/2026-11-01");
      const chart = page.getByRole("slider");
      await chart.press("Home");
      await page.evaluate(() => document.fonts.ready);
      const shapes: { height: number; fits: boolean }[] = [];
      for (const _ of outages) {
        shapes.push(
          await page.locator(".readout").evaluate((readout: HTMLElement) => ({
            height: readout.offsetHeight,
            fits: readout.scrollWidth <= readout.clientWidth,
          })),
        );
        await chart.press("ArrowRight");
      }
      expect(shapes).toEqual(outages.map(() => ({ height: shapes[0].height, fits: true })));
    });
  }
}

const SUPPLIES = {
  "on grid": { volts: "230", [POINT.batteryPower]: "0" },
  charging: { volts: "231.5", [POINT.batteryPower]: "-5000" },
  outage: { volts: "0", [POINT.batteryPower]: "10640", [POINT.inverterTemperature]: "50" },
};

for (const locale of ["uk", "en"] as const) {
  for (const width of [320, 390, 1280]) {
    test(`the Inverter overview keeps its place across power states (${locale}, ${width} px)`, async ({ page }) => {
      let supply: Record<string, string> = SUPPLIES["on grid"];
      await page.route(to(API.device), async (route) => {
        const response = await route.fetch();
        if (!response.ok()) return route.fulfill({ response });
        const snapshot = (await response.json()) as DeviceSnapshot | null;
        if (!snapshot) return route.fulfill({ response });
        const voltages: string[] = PHASES.map(gridVoltageKey);
        const dataList = snapshot.dataList.map((point) => ({
          ...point,
          value: voltages.includes(point.key) ? supply.volts : (supply[point.key] ?? point.value),
        }));
        return route.fulfill({ json: { ...snapshot, dataList } });
      });
      await page.setViewportSize({ width, height: 900 });
      await signIn(page);
      await speak(page, locale);
      await page.emulateMedia({ reducedMotion: "reduce" });
      // The station meets its inverter in the first collection.
      await expect.poll(async () => (await page.request.get(API.device)).json()).not.toBeNull();
      const shapes: Record<string, unknown> = {};
      for (const [name, values] of Object.entries(SUPPLIES)) {
        supply = values;
        await page.goto("/inverter");
        await expect(page.locator(".vitals")).toBeVisible();
        await page.evaluate(() => document.fonts.ready);
        shapes[name] = await page.evaluate(() =>
          [".inverter-head", ".segmented.is-sections", ".vitals"].map((selector) => {
            const { top, height } = document.querySelector(selector)!.getBoundingClientRect();
            return [Math.round(top), Math.round(height)];
          }),
        );
      }
      expect(shapes).toEqual(Object.fromEntries(Object.keys(SUPPLIES).map((name) => [name, shapes["on grid"]])));
    });
  }
}

/** 26 December until 14:20 in Kyiv: off mains 00:00–01:22, and again since 08:15. */
function dayWithOutages(sync: Sync): Sync {
  const start = Date.parse("2026-12-26T00:00:00+02:00") / 1000,
    now = start + 14 * HOUR + 20 * MINUTE_S;
  const back = start + 82 * MINUTE_S,
    lost = start + 8.25 * HOUR;
  const points = Array.from({ length: (now - start) / 180 }, (_, i): Sample => {
    const ts = start + i * 180,
      on = ts >= back && ts < lost;
    const soc = on ? 100 : ts < back ? 97 - (ts - start) / 1200 : 100 - (ts - lost) / 800;
    return { ts, use_power: 2600, grid_power: on ? 2600 : 0, batt_power: on ? 0 : 2580, soc, grid_v: on ? 230 : 0 };
  });
  const grid = [
    { from: start, to: back, on: false },
    { from: back, to: lost, on: true },
    { from: lost, to: now, on: false },
  ];
  return {
    ...sync,
    serverTime: now,
    status: {
      ...sync.status,
      reading: { observedAt: now - 60, soc: 73, ...offGrid },
      grid: { on: false, since: lost },
    },
    day: dayPatch({ date: "2026-12-26", points, grid, totals: null }, null),
  };
}

for (const locale of ["uk", "en"] as const) {
  test(`an ongoing outage has the shape of an ended one (${locale})`, async ({ page }) => {
    await page.routeWebSocket(LIVE_SOCKET, (socket) => {
      socket.connectToServer().onMessage((message) => {
        const sync = typeof message === "string" && message.startsWith("{") ? (JSON.parse(message) as Sync) : null;
        socket.send(sync?.t === "sync" ? JSON.stringify(dayWithOutages(sync)) : message);
      });
    });
    await speak(page, locale);
    await page.goto("/history");
    const list = page.locator(".outages");
    await expect(list.locator("li")).toHaveCount(2);
    await page.evaluate(() => document.fonts.ready);

    for (const width of [320, 360, 390, 430, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      const [ongoing, ended] = await list.locator("li").evaluateAll((rows) =>
        rows.map((row) => {
          const box = (selector: string) => row.querySelector(selector)!.getBoundingClientRect();
          const facts = [...row.querySelectorAll(".outage-meta > span")].map((fact) => fact.getBoundingClientRect());
          return {
            head: Math.round(box(".outage-head").height),
            meta: Math.round(box(".outage-meta").height),
            facts: facts.length,
            fits:
              facts.every((fact) => fact.right <= row.getBoundingClientRect().right + 1) &&
              box(".outage-head").right >= box(".outage-head > :last-child").right - 1,
            oneLine: facts.every((fact) => fact.top === facts[0].top),
            text: row.querySelector(".outage-head")!.textContent,
          };
        }),
      );
      expect(ongoing.text).toContain(LOCALES[locale]["common.ongoing"]);
      expect(ongoing, `${width} px`).toMatchObject({ head: ended.head, meta: ended.meta, facts: 2, fits: true });
      if (width >= 360) expect(ongoing.oneLine, `one line at ${width} px`).toBe(true);
    }
  });
}
