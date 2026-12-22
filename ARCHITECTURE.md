# Architecture

[Overview](README.md) · [Deployment](DEPLOY.md)

One Durable Object, `Station`, monitors one Deye station. It owns the station's SQLite storage, collects from its own alarm, serves the whole HTTP API with Hono, and holds the dashboards' WebSockets. The Worker in front of it only routes. Preact with signals renders the dashboard.

```mermaid
flowchart TD
    Alarm["Alarm, every 60 s"] --> Collect["Collection"]
    Collect --> Deye["Deye Open API v1.0"]
    Collect --> Store[("Station SQLite")]
    Collect --> Push["WebSocket push"]
    Collect --> Jobs["Due jobs"]
    Collect --> Alerts["Telegram alerts"]
    Visitor["Dashboard"] -->|/api/live, /api/history| Station["Station routes"]
    Bot["Telegram webhook"] --> Station
    Station --> Store
    Cron["Cron, every 30 min"] -->|restart a lost alarm| Alarm
```

## Request path

The Worker sends `/api/*`, including the WebSocket upgrade, to the station named by `DEYE_STATION_ID` (`ctx.exports.Station.getByName`). Everything else is the app's static files. The Worker's cron only checks that the station's alarm is set. Input gates hold other events only while storage is awaited; while the station waits for Deye, a request can run. So every write is an idempotent upsert inside a synchronous transaction, and the Deye login is shared by concurrent callers.

## Collection

Every minute the alarm re-arms itself first, so an error never stops collection. Then it:

1. asks Deye, when a new reading can be there (the stored one is over 3 min 15 s old): the inverter (`device/latest`), and `station/latest` only when the inverter's reading is missing, incomplete or over five minutes old; the device list is cached for an hour, the alarm list and today's energy totals for five minutes, and inverter history is stored every fifteen minutes;
2. stores the reading, today's totals, the inverter snapshot and collection health in one transaction; a reading with a stale timestamp only marks the station frozen;
3. rebuilds grid state (on or off mains) from the new sample;
4. schedules a gap refill when the previous sample is more than 12 minutes old;
5. runs the jobs that are due, each recording its own error;
6. assesses collection health (collection failing, Deye login on hold, frozen readings) and queues and sends Telegram alerts, also after a failed collection;
7. pushes a `tick` to open dashboards.

Each power and charge value comes from the inverter, else from the station; sources more than five minutes apart are not combined. Missing power stays `null`; a measured zero stays zero.

Grid presence uses the highest reported phase voltage, above 150 V, when available; otherwise power flow can provide evidence in a backup-only installation. A sample holds its state for at most ten minutes; longer gaps are unknown time, not outages.

| Deye endpoint | Purpose |
| --- | --- |
| `POST /account/token` | Obtain a bearer token, good for 60 days. The password is sent hashed. Refused sign-ins back off from 60 s to 6 h. |
| `POST /station/latest` | The station's current measurements, to fill in for the inverter's. |
| `POST /device/historyRaw` | The inverter's past readings, grid voltage included, to refill missing samples. |
| `POST /station/history` | Energy totals of a day or of a month's days. |
| `POST /station/device` | The station's devices. |
| `POST /device/latest` | Inverter measurements, at most ten serial numbers per call. |
| `POST /station/alertList` | The inverter's alarms. |
| `POST /config/battery` | Battery reserve settings, when the application has access. |

### Calls to Deye

[`src/worker/deye/`](src/worker/deye/) follows Deye's [API reference](https://developer.deyecloud.com/api) and [best practices](https://developer.deyecloud.com/best-practices). Every answer is read by a schema of its documented fields; a call answers or throws one of three errors:
- **`DeyeRefusal`**: Deye understood the call and declines it. Only the codes about the token (`2101017`, `2101019`) lead to a new login; the other `2101…` codes are about the call.
- **`DeyeUnavailable`**: no connection, a server error, HTTP 429, or a page instead of JSON.
- **`DeyeHold`**: the call was not made. After failures in a row a path is left alone for 1, 2, 4, then 5 minutes. HTTP 429 stops every path, for up to 15 minutes or as long as `Retry-After` says. The pauses are stored in `deye_pauses`.

Deye plans a base quota of about 100,000 requests a month and 60 a minute per application. The inverter publishes a reading every three minutes, and it arrives within a minute (measured in December 2026), so the station asks one or two times per reading: 14,000 to 29,000 requests a month. Alarms and today's totals add about 14,000, the device list and the daily jobs about 1,000. That makes 30,000 to 45,000 a month. While the logger is offline the station asks both sources every minute, about 2,900 a day. Each collection logs its count as `tick.deyeRequests`; the [usage page](https://developer.deyecloud.com/usage) shows Deye's own.

## Jobs

Periodic work is a row in the `jobs` table with its next run time and state.

| Job | Does | Next run |
| --- | --- | --- |
| `prune` | Deletes samples older than 90 days and inverter history older than 180. | Next station midnight |
| `gap` | Refills a hole in the samples from Deye's history; gives up after 24 h. | Hourly while pending |
| `settle` | Re-reads yesterday's totals after midnight and once more after 08:00. | Hourly until done |
| `month` | Compares last month with Deye's month list on days 2–8 after 09:00. | Hourly until done |
| `battery` | Battery health over 60 days of samples (about 29k rows read at Deye's three-minute cadence). The battery voltage at mid charge, which rates the pack in kWh, is kept as inverter reports arrive. | Daily |
| `batteryConfig` | Reads the battery reserve settings. | Daily |

## Storage

All tables live in the object's SQLite database and are created from one schema; a later change to it comes with one upgrade step.

| Table | Contents |
| --- | --- |
| `samples` | Minute samples: power, charge, grid voltage. 90 days. |
| `daily` | Station-local energy totals and outage minutes. Kept forever. |
| `grid_spans` | Stretches of known grid state (`start`, `end`, `on_grid`). Kept forever. |
| `device_samples`, `device` | Inverter history (180 days), the latest snapshot, battery channels seen, battery settings. |
| `reading`, `health`, `live_status` | The latest building reading; collection health and caches; the status pages are sent. |
| `jobs` | Periodic work. |
| `deye_pauses` | Deye paths left alone after failures. |
| `deye_auth`, `auth`, `pin_failures`, `settings` | Deye token, sign-in backoff; session epoch; wrong PINs, each with its time and hashed client; operator settings. |
| `alert_state`, `alert_outbox` | Alert baselines and the collection problems already reported; pending and recent Telegram deliveries (kept 180 days). |

The database is bound to its station and time zone; a mismatch fails every request. Imports fill gaps without replacing stored readings and rebuild grid state from the earliest imported sample.

## Live data

The wire format lives in [`src/shared/contract/`](src/shared/contract/) and is version 3. Every message from the station is one shape, a `sync`: the server's build and time, the status, and optionally a day patch. A patch carries today's samples from a given second on (`since`), or the whole day (`since: null`), as columns with one time base, plus today's grid spans and totals.

- **Connect.** `GET /api/live?date=…&after=…` upgrades to a WebSocket. The page says which day it holds and its newest sample, and the first `sync` brings only what it lacks. Pages of another site get 403, and past 300 open sockets 503 with `Retry-After`.
- **Collection.** After each collection every socket gets one `sync` with the samples since the newest one the station held before; after a day change or an import, the whole day.
- **Resync.** A page that cannot apply a patch (another day, a gap) sends `resync` with what it holds. A second resync within 10 s gets the status only; more than 30 messages a minute closes the socket with 1008.
- **Status row.** The status is cached in memory and in the `live_status` row, so a connect after hibernation reads one row instead of rebuilding it.

It answers `ping` with `pong` by the runtime's auto-response, so heartbeats never wake it. `GET /api/status?date=…&after=…` returns the same `sync` over plain HTTP.

The page's `StationLink` ([`src/client/state/link.ts`](src/client/state/link.ts)) keeps the status and today in signals and needs no session:
- **First paint.** The data saved on the device is read before the first paint, so a returning page starts with what it last knew; the saved day only while it is still today. The server's clock is saved with it, so the age of a reading is right even offline. Until the station answers, an old reading is shown with its date and time ("Power was on"). `contact` says what is known about reaching the station: `checking` at the start and after a minute or more in the background, then `ok` or `lost`. The page says the server cannot be reached only when it is `lost`.
- **Splash.** `index.html` draws a splash over the main page. [`splash.ts`](src/client/app/splash.ts) removes it once the station has answered, after 0.8 s at the earliest and 2.5 s at the latest. When the app's own files do not load, a script in `index.html` shows a message with another try instead.
- **Loading.** Every other wait follows the same rules ([`Placeholder.tsx`](src/client/ui/Placeholder.tsx), [`useLoad.ts`](src/client/hooks/useLoad.ts)): a screen opened again starts with what it had, the period on screen stays until the next one is ready ([`useOutgoing.ts`](src/client/hooks/useOutgoing.ts)), and placeholders take the content's places and appear only after 0.3 s. Signing out empties what screens have loaded, and an answer still on its way is dropped.
- **Socket.** It opens the socket, which must bring a `sync` within 5 s. Each `sync` is validated; the server's time sets the page's clock.
- **Falling back to HTTP.** A socket that fails first fetches `/api/status` and retries after 1, 2, then 4 s. After three failures in a row the page polls `/api/status` every minute and tries the socket every 5 minutes.
- **Heartbeat.** A live socket is pinged every 25 s while visible and dropped if nothing comes back within 8 s.
- **Background.** After a minute in the background the socket closes. Coming back reconnects at once (also when a retry was pending), or pings the open socket and asks for a resync.

## Deploys and outdated pages

- **Build id.** Vite stamps one build id (UTC time and commit) into the app and the Worker. The station names it in `X-App-Build` on every `/api` answer and in every `sync`. The page reads it before the rest of a message, so a changed format cannot hide it ([`version.ts`](src/client/app/version.ts)).
- **Update screen.** A page that sees another build gives way to a screen with one button, **Refresh**, and closes its live link: an outdated page is never used. The button waits until the service worker has stored the new version, then reloads. A failed download is reported, and the button works again.
- **Service worker.** The worker ([`src/sw.ts`](src/sw.ts)) loads pages from the network and falls back to the saved app only when the network fails, answers with a server error or takes over 3 s. An app opened online is therefore the current one. A new worker takes over as soon as it has stored its files.
- **Missing files.** After a deploy a page can ask for a file before it has reached every Cloudflare location. The Worker answers 404 with `no-store`, never the page, so no browser keeps a wrong copy under a file's name. `npm run deploy` waits until the page and its files are served.
- **Unknown API paths** answer 404 before the session check, so an outdated page never takes a removed endpoint for a lost session.

## Browser reports

The Worker itself (not the station) takes `POST /api/_client` and only logs it as `{ client: { build, events } }`. Events are capped at 20 a request and must be short scalars. Pages report:
- `boot`;
- `first` (time to first data and whether it came over the socket or HTTP);
- `ws` (socket failures);
- `mode` (polling on or off);
- `skew` (the page is outdated);
- `error`.

In Workers Observability they are the events whose `source` has a `client` field (filter on `$workers.scriptName`, then select `source.client`).

## Access

- **Public:** `GET /api/live`, `GET /api/status`, `GET /api/history`, `GET /api/ping`, and `POST /api/_client` for browser reports. Anyone with the dashboard URL can read building data.
- **Operator:** a signed session cookie, given for the PIN and valid for a year, for inverter reads, settings, events, health, imports, exports and purges. Its key includes the PIN, so a new PIN signs everyone out; so does `POST /api/_logout_all`. The app itself has no sign-out. The session is checked route by route, and unknown API paths answer 404 to everyone.
- **PIN guard.** Wrong PINs are counted per client (an HMAC of its address, never the address) in `pin_failures`: three are free, then each waits 5 s, doubling to 15 minutes. Each counts for an hour, or until that client enters the right PIN. After 100 wrong PINs within 15 minutes from all clients together, everyone waits until the oldest of them is 15 minutes old.
- **Telegram:** the Worker checks the webhook's secret before it wakes the station; a request without it gets 404. The private menu shows the same building data as the dashboard. The group card answers only in its configured private group and shows the charge to the person who pressed. Alerts go to the configured user IDs in private chats; Telegram retries stop two hours after an alert was recorded.
- **Monitoring:** `GET /api/ping` is public and answers 200, or 503 with the kinds of the current problems, for an outside uptime monitor. It reveals no readings.

## Source map

| Path | Responsibility |
| --- | --- |
| [`src/worker/index.ts`](src/worker/index.ts) | Worker: routing, cron watchdog, exports `Station`. |
| [`src/worker/station/Station.ts`](src/worker/station/Station.ts) | The Durable Object shell: storage, alarm, WebSockets. |
| [`src/worker/station/collection/`](src/worker/station/collection/) | One collection cycle (`collector.ts`): asking Deye (`fetch.ts`), combining its sources (`observation.ts`), storing the result (`store.ts`). |
| [`src/worker/station/storage/`](src/worker/station/storage/) | The SQL interface, the schema and its upgrades, and the only writers of `samples` and `daily`. |
| [`src/worker/station/grid/`](src/worker/station/grid/) | Whether mains is there: stored spans and outage minutes (`spans.ts`), the state now (`power.ts`), losses and returns (`events.ts`). |
| [`src/worker/station/device/`](src/worker/station/device/) | The inverter: latest snapshot, trends, battery channels, voltage at mid charge, battery settings. |
| [`src/worker/station/jobs/`](src/worker/station/jobs/) | The job runner and each job. |
| [`src/worker/station/history/`](src/worker/station/history/) | Day, month and year reads (`read.ts`); refills from Deye (`refill.ts`, `month.ts`); export and import of tables (`transfer.ts`); purge. |
| [`src/worker/station/http/`](src/worker/station/http/) | HTTP API (Hono): one module each for the public, sign-in, operator and maintenance routes; request validation, sessions, PIN guard. |
| [`src/worker/station/live/`](src/worker/station/live/) | The status and day patches (`view.ts`); the sockets (`hub.ts`). |
| [`src/worker/station/monitor/`](src/worker/station/monitor/) | Collection problems (`problems.ts`), when to alert about them (`alerts.ts`) and Telegram delivery (`outbox.ts`). |
| [`src/worker/deye/`](src/worker/deye/) | Deye client: transport, pauses, login, and one module each for the station, the inverter and the history. |
| [`src/worker/telegram/`](src/worker/telegram/) | Bot API calls, webhook, messages. |
| [`src/client/state/`](src/client/state/) | The station link (socket, HTTP fallback, heartbeat), saved data, what screens have loaded, the server's clock, the operator role. |
| [`src/client/app/`](src/client/app/) | The page itself: the splash, routes, device storage, page events, service worker, version check, browser reports. |
| [`src/client/domain/`](src/client/domain/) | Screen models without UI: now, a day, forecast, inverter, diagnostics. |
| [`src/client/features/`](src/client/features/) | One folder per screen, and the bar around them (`shell/`). |
| [`src/client/charts/`](src/client/charts/), [`ui/`](src/client/ui/), [`hooks/`](src/client/hooks/) | Charts on one shared frame, common components, hooks. |
| [`src/worker/clientReport.ts`](src/worker/clientReport.ts) | Browser loading reports, logged by the Worker. |
| [`src/sw.ts`](src/sw.ts) | Service worker: pages from the network, precache offline. |
| [`src/shared/contract/`](src/shared/contract/) | Everything the station and pages exchange: types, and valibot schemas for what is validated. |
| [`src/shared/`](src/shared/) | What both the station and the page use: power calculations, freshness, calendar, configuration rules, common locale catalogs. |
| [`scripts/`](scripts/) | Deploy, backup, and Telegram setup, on the Worker's own rules and names; and `npm run icons`, which draws the browser and home-screen icons from the mark in [`src/shared/logo.ts`](src/shared/logo.ts). |
| [`mock/`](mock/) | A mock Deye API for development and tests. |

## Forecast

The status carries the battery capacity, the charge the inverter shuts down at (`cutoffSoc`) and where that came from: Deye's battery settings when the account may read them (this one may not: Deye answers `2101042`), else the operator's setting, else 10 %. The page ([`src/client/domain/forecast.ts`](src/client/domain/forecast.ts)) counts down to the cutoff, never to 0 %. Off mains it shows a range: sooner at the high draw of the last hour (the 90th percentile of discharging samples, `highBattW`), later at the 15-minute average. Past 18 hours it gives hours instead of a clock time.

## Collection health

[`monitor/problems.ts`](src/worker/station/monitor/problems.ts) derives the current problems from what the station already stores:
- **collection**: no successful collection for over five minutes, caused by a Deye login hold (with when logins resume) or by Deye not answering;
- **frozen**: Deye answers, but the newest reading is older than 12 minutes;
- **stalled**: no collection was even tried for 5 minutes, so the alarm is not running. Only a request can see this; the cron watchdog restarts the alarm within 30 minutes.

`GET /api/_health` lists them for the operator and `GET /api/ping` for an outside monitor. Each collection tells the alert recipients about a collection or frozen problem once it has lasted 15 minutes, and once more when it ends. With no recipients configured nothing is evaluated or stored.

## Tests

`npm test` runs three Vitest projects:
- **unit** (`*.test.ts`): pure modules in Node; station modules take a small synchronous `Sql` interface and run on Node's built-in SQLite ([`test/support/sql.ts`](test/support/sql.ts)).
- **ui** (`*.ui.test.tsx`): components in happy-dom with Testing Library, answering `fetch` with fixtures.
- **worker** (`*.worker.test.ts`): the real Worker and station object in the Workers runtime ([`@cloudflare/vitest-plugin`](https://developers.cloudflare.com/workers/testing/vitest-integration/)), with every outbound request answered by the mock Deye. They cover the sockets, the HTTP API, sessions, the PIN guard and the Telegram webhook.

`npm run e2e` runs [Playwright](https://playwright.dev) in the installed Chrome ([`e2e/`](e2e/)). The dev server with the mock Deye and an empty in-memory station covers the live socket and its HTTP fallback, a returning page asking only for what it lacks, History, operator sign-in, the settings dialog and the language switch. The built app covers what is on screen frame by frame while it opens, the update screen, and the service worker: pages from the network, and the saved app without one.

## Page delivery

Residents load the app chunk and a `vendor` chunk (Preact, signals, the message runtime, valibot). A deploy that changes only app code leaves `vendor` cached. The operator's **Inverter** screen is a separate chunk loaded after sign-in; if it fails to load, the page offers a reload. Messages are parsed at build time by [`tools/messages.ts`](tools/messages.ts); the page carries `intl-messageformat` without its ICU parser.

## Languages

Ukrainian and English use the same components. The browser stores its language choice in a signal; changing it re-renders messages, charts and diagnostics without reloading data. Login responses carry an error code and retry interval, and the dashboard renders the message in the selected language. The Telegram bot uses Ukrainian.

To add a language, extend [`localeSettings`](src/shared/locales/config.ts), add a [dashboard catalog](src/client/i18n/), and translate the [shared catalogs](src/shared/locales/). `VITE_APP_LOCALE` sets the build default and the installable app's manifest language, not the calendar or the user's saved choice. `VITE_APP_SHORT_NAME` overrides the home-screen label; keep a building-specific value in an ignored `.env.local`.
