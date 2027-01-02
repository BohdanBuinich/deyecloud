# Architecture

[Overview](README.md) · [Deployment](DEPLOY.md)

One Durable Object, the **station**, does all the work for one building: it collects readings, stores them, answers the API and holds the dashboards' connections. The Worker in front of it only routes requests.

```mermaid
flowchart LR
    Clients["Dashboards<br>Telegram"] <--> Worker["Worker"]
    subgraph Cloudflare
        Worker <-->|"/api/*"| Station["Station<br>Durable Object"]
        Cron["Cron"] -.->|watchdog| Station
        Station <--> DB[("SQLite")]
    end
    Station -->|asks| Deye["Deye Cloud"]
```

The cron runs every 30 minutes and only restarts the station's alarm if it was lost.

**Built with:** Preact and signals for the dashboard, Hono for the API, Valibot to check everything that comes from outside, Vite for the build.

## Collection

The station's alarm fires every minute. It schedules the next one first, so an error never stops collection.

```mermaid
flowchart LR
    Ask["Ask Deye,<br>if a reading is due"] --> Store["Store it,<br>update outages"]
    Store --> Jobs["Run<br>due jobs"]
    Jobs --> Alerts["Send<br>alerts"]
    Alerts --> Push["Update<br>dashboards"]
```

The inverter publishes a reading every 3 minutes, and Deye has it within another minute. The station therefore asks once the stored reading is 3 min 15 s old. It asks the inverter first, and Deye's figures for the whole station only when the inverter's are missing, incomplete or old.

The station saves the reading, its sample, the outage spans and any gap to repair in one transaction. A failed write leaves the previous reading in place so the next poll can retry. If the device list fails to refresh, the station uses the last known list and tries again on the next poll.

### Reading the data

- **Missing is not zero.** A value Deye does not give is stored as `null`.
- **Sources are not mixed** when they are more than 5 minutes apart.
- **The grid is on** when any phase has at least 150 V. Without a voltage, the power flow decides: buying from the grid or charging the battery means on, running on the battery alone means off.
- **Off mains, all energy is the battery's.** The inverter reads load and battery power at slightly different moments, so the difference between them is not grid power, and **Now** and **History** show the load for both. The **Inverter** screen shows each as it was read. On mains, the battery gives what it discharges and the grid the rest.
- **Silence is not an outage.** A reading counts for at most 10 minutes. After that the grid state is unknown until the next one.

### Talking to Deye

The client in [`src/worker/deye/`](src/worker/deye/) follows Deye's [API reference](https://developer.deyecloud.com/api). A call returns checked data or throws one of three errors:

| Error | Means | Then |
| --- | --- | --- |
| `DeyeRefusal` | Deye understood and said no | Signs in again if the token was the reason |
| `DeyeUnavailable` | No connection, a server error or a rate limit | Pauses that call for 1, 2, 4, then 5 minutes. A rate limit pauses all calls, for up to 15 minutes |
| `DeyeHold` | The call was not made because of a pause | Waits |

Refused sign-ins wait from 1 minute up to 6 hours. In normal work the station makes 30,000–45,000 calls a month; Deye plans about 100,000 for an application.

<details>
<summary>Deye endpoints in use</summary>

| Endpoint | For |
| --- | --- |
| `/account/token` | Signing in; a token lasts 60 days |
| `/device/latest` | The inverter's current reading |
| `/station/latest` | The station's figures, to fill in for the inverter's |
| `/station/device` | The list of devices |
| `/station/alertList` | The inverter's alarms |
| `/device/historyRaw` | Past readings, to refill gaps |
| `/station/history` | Energy totals by day |
| `/config/battery` | Battery settings, when the account may read them |

</details>

### Jobs

Each job keeps its next run in the `jobs` table. One that fails is tried again in 10 minutes and does not hold up the others.

| Job | Does | Runs |
| --- | --- | --- |
| `gap` | Refills a gap of more than 12 minutes from Deye's history | Hourly for up to a day |
| `settle` | Re-reads yesterday's totals, which Deye finishes late | After midnight and after 08:00 |
| `month` | Compares last month with Deye's totals | Days 2–8, until they agree |
| `battery` | Measures the battery's wear, the forecast's accuracy and the charging times | Daily |
| `cutoff` | Reads the charge the inverter shuts down at | Daily |
| `prune` | Deletes data past its keeping time | Daily |

## Storage

Everything is in the station's own SQLite database, defined in [`schema.ts`](src/worker/station/storage/schema.ts).

| Data | Tables | Kept |
| --- | --- | --- |
| Outages and daily totals | `grid_spans`, `daily` | Forever |
| Readings | `samples` | 90 days |
| Inverter history | `device_samples` | 180 days |
| Alert deliveries | `alert_outbox` | 180 days |
| Current state | `reading`, `device`, `live_status`, `health`, `alert_state` | Latest only |
| Settings, sign-in and work in progress | `settings`, `auth`, `pin_failures`, `deye_auth`, `deye_pauses`, `jobs` | While needed |

The station can serve requests while it waits for Deye. Related writes run together in synchronous transactions. Startup checks the schema version, station ID and time zone in one transaction. On a mismatch the station refuses to start and its storage stays as it is.

[Backup and restore](DEPLOY.md#backups) use the table list in [the shared contract](src/shared/contract/backup.ts). The [transfer module](src/worker/station/history/transfer.ts) defines how each table is validated and merged.

## Live dashboard

The station sends one kind of message, a `sync`: the current status and the part of today the page does not have yet. The same message comes over the WebSocket (`/api/live`) and over HTTP (`/api/status`). Its format is in [`src/shared/contract/`](src/shared/contract/).

```mermaid
stateDiagram-v2
    [*] --> Connecting: show saved data
    Connecting --> Live: first sync within 5 s
    Connecting --> Retrying: socket failed
    Live --> Retrying: connection lost
    Retrying --> Connecting: after 1 s, then 2 s
    Retrying --> Polling: 3 failures in a row
    Polling --> Live: socket works again
    Live --> Paused: 1 min in the background
    Paused --> Connecting: page shown again
```

- **Retrying** also fetches the status over HTTP. Once a socket sync arrives, the page discards any outstanding HTTP response so it cannot overwrite the reading, server clock or offline cache.
- **Polling** asks over HTTP every minute and tries the socket every 5 minutes.
- **A live socket** is pinged every 25 s. The runtime answers, so pings do not wake the station.

### Loading

A returning page shows its saved data at once, with the reading's date and time until the station answers. Only the main page has a splash, for 0.8 to 2.5 s. Elsewhere the old content stays until the new is ready, and placeholders appear only after 0.3 s.

### Updates

An outdated page is never used. Every answer names the station's build, and a page of another build gives way to a screen with a single **Refresh** button. The button waits until the [service worker](src/sw.ts) has stored the new version, then reloads.

The service worker takes pages from the network. It uses the saved app only when the network fails, returns a server error or takes over 3 s.

## Battery forecast

The station works the forecast out with every reading; the page shows it and counts down.

| Shown | Worked out from |
| --- | --- |
| Off mains: how long the battery lasts | The average load of the last 24 hours. The last hour's median counts at first and fades within a few hours, so a pump that stops for a while does not promise a longer night, and a lift changes nothing |
| Its range | How far off the same method was over the station's last 14 days: wide enough for 9 of 10 replays, between ±10 and ±30 %. It is ±30 % while the station has too little history |
| Charging: when it is full | How long each percent took in earlier charges, because charging slows near the top |
| On mains: the reserve | The same estimate as off mains, as one number |

Two more facts go into it, each from the first source that has it:

| Fact | From |
| --- | --- |
| What the battery holds | The operator's setting, the capacity measured over past discharges, the BMS's rating. The rating counts only when the station has a single inverter |
| Where the countdown ends | Deye's battery settings, the operator's setting, 10 % |

- **A full battery hides some energy.** The first percent gives about three times as much as any other, so the capacity is measured only below it. Hours without output do not count as a low load.
- **A raised load may stay.** When the last hour is above the day's average, the early end of the range assumes it stays so. The median takes about half an hour to notice, which is the price of ignoring lifts.
- **A lowered charging current** makes the full time too early until the station has seen a few charges at it.
- **A few readings prove nothing.** With under half an hour of readings in the last hour, only the day's average counts. With under an hour in the whole day, there is no forecast.
- **Past four days** the page says only "over 4 d".

The code is in [`battery/`](src/worker/station/battery/).

## Access

| Who | Can | Protected by |
| --- | --- | --- |
| Anyone with the address | See **Now** and **History** | Nothing: this data is public |
| Operators | See the inverter, change settings, manage data | A PIN, then a signed cookie for a year |
| Telegram | Call the bot's webhook | A secret, checked before the station wakes |

After three wrong PINs, each further try waits: 5 s at first, doubling up to 15 minutes. If 100 wrong PINs come within 15 minutes from all visitors together, everyone waits. Addresses are stored only as keyed hashes.

## Health

| Problem | Means |
| --- | --- |
| `collection` | No successful collection for over 5 minutes |
| `frozen` | Deye answers, but its newest reading is over 12 minutes old |
| `stalled` | Nothing was even tried for 5 minutes: the alarm has stopped |

`/api/ping` names them for an uptime monitor, and `/api/_health` adds the details for operators. [Alerts](DEPLOY.md#telegram-bot) report the first two; a stopped station cannot report itself, so `stalled` needs the outside monitor.

Browsers report failed connections, loading times and errors to `/api/_client`. The Worker only logs them.

## Addresses

The address keeps the place, so reloading, sharing a link and going Back all work.

| Address | Opens |
| --- | --- |
| `/` | **Now** |
| `/history`, `/history/month`, `/history/year` | The day, month or year running now |
| `/history/day/2026-12-19` | That day; `month` and `year` open the ones around it |
| `/inverter/battery` | A section: `phases`, `battery`, `trends` or `log` |
| `/inverter/trends/grid/7` | A trend and its days: `charge`, `grid`, `battery` or `temperature`, over 1, 7 or 30; `/L1-L3` at the end of `grid` keeps those phases |
| `/inverter/log/alerts` | The log with a filter: `alerts` or `events` |

[`route.ts`](src/client/app/route.ts) reads and writes them. Tabs, sections and days are links and add a step for Back; choosing a period, a trend or a filter does not.

## Source map

```text
src/
├── worker/
│   ├── index.ts        routing, the cron watchdog
│   ├── deye/           the Deye client
│   ├── telegram/       the bot: webhook, messages
│   └── station/
│       ├── Station.ts  the Durable Object: alarm, sockets
│       ├── collection/ one collection, from asking to storing
│       ├── grid/       outages
│       ├── device/     the inverter: snapshot, trends
│       ├── battery/    its capacity and wear, how long it lasts, when it is full
│       ├── history/    reading, refilling, export and import
│       ├── jobs/       the job runner and each job
│       ├── live/       what open dashboards get
│       ├── monitor/    problems and alerts
│       ├── http/       API routes, sign-in, PIN guard
│       └── storage/    schema and SQL access
├── client/
│   ├── features/       one folder per screen
│   ├── domain/         what the screens show, without UI
│   ├── live/           the live link, server clock and offline data
│   ├── state/          session and cached screen data
│   ├── app/            splash, routes, updates
│   ├── charts/ ui/ hooks/ styles/
│   └── i18n/           Ukrainian and English texts
├── shared/             rules and types both sides use
│   ├── api.ts          every endpoint and header
│   ├── measures.ts     Deye's names for the inverter's points
│   ├── page.ts         storage keys and colours index.html starts with
│   ├── contract/       what the page and the station exchange
│   └── locales/        texts both sides use
└── sw.ts               the service worker
mock/                   a mock Deye for development and tests
scripts/                deploy, backup, Telegram setup, icons
site/                   builds this documentation
```

## Tests

Run `npm run check` for all five TypeScript projects, lint, formatting and the three Vitest suites. To run a single suite, use `npm test -- --project unit`, replacing `unit` with the project you need.

| Project | Environment |
| --- | --- |
| `unit` | Node.js and in-memory SQLite |
| `ui` | Preact components in happy-dom |
| `worker` | Worker and Durable Object in the local Workers runtime |

Run `npm run e2e` with the [local configuration](README.md#get-started) and Chrome installed. Playwright serves the production build in preview mode with the [mock inverter](mock/) and in-memory station storage. The tests ignore any local `DEYE_BASE_URL` override.

[CI](.github/workflows/ci.yml) checks the app and browser tests. The [documentation workflow](.github/workflows/docs.yml) tests the guides and publishes them from `main`. App releases use [the deployment script](DEPLOY.md#publish-the-dashboard).

## Adding a language

1. Add it to [`localeSettings`](src/shared/locales/config.ts).
2. Translate the [dashboard texts](src/client/i18n/) and the [shared texts](src/shared/locales/).

The app opens in Ukrainian unless `VITE_APP_LOCALE` says otherwise, and remembers each visitor's choice. The Telegram bot speaks Ukrainian only.
