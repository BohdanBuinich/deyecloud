# Architecture

[Overview](README.md) · [Deployment](DEPLOY.md)

One Durable Object, `Station`, monitors one Deye station. It owns the station's SQLite storage, collects from its own alarm, serves the whole HTTP API with Hono, and holds the dashboards' WebSockets. The Worker in front of it only routes. React renders the dashboard.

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

The Worker sends `/api/*`, including the WebSocket upgrade, to the station named by `DEYE_STATION_ID` (`ctx.exports.Station.getByName`). Everything else is the app's static files. The Worker's cron only checks that the station's alarm is set. The object's input gates serialise requests and the alarm, so the code needs no locks, claim rows or single-flight promises.

## Collection

Every minute the alarm re-arms itself first, so an error never stops collection. Then it:

1. reads `station/latest` and `device/latest`; the device inventory is cached for an hour, the alarm list and today's energy totals for five minutes, and inverter history is stored every fifteen minutes;
2. stores the reading, today's totals, the inverter snapshot and collection health in one transaction; a reading with a stale timestamp only marks the station frozen;
3. rebuilds grid state (on or off mains) from the new sample;
4. schedules a gap refill when the previous sample is more than 12 minutes old;
5. runs the jobs that are due, each recording its own error;
6. queues and sends Telegram alerts;
7. pushes a `tick` to open dashboards.

The adapter normalizes offset-bearing timestamps and Unix seconds or milliseconds to Unix seconds. For power and charge it uses inverter readings when available and station readings as a fallback; sources more than five minutes apart are not combined. Missing power stays `null`; a measured zero stays zero.

Grid presence uses the highest reported phase voltage, above 150 V, when available; otherwise power flow can provide evidence in a backup-only installation. A sample holds its state for at most ten minutes; longer gaps are unknown time, not outages.

| Deye endpoint | Purpose |
| --- | --- |
| `POST /account/token` | Obtain a bearer token. The password is sent hashed. Failed sign-ins back off from 60 s to 6 h. |
| `POST /station/latest` | The station's current measurements. |
| `POST /station/history` | Intraday frames (granularity 1) and daily energy totals for a day or a month (granularity 2). |
| `POST /station/device` | The station's devices. |
| `POST /device/latest` | Inverter measurements, at most ten serial numbers per call. |
| `POST /station/alertList` | The inverter's alarms. |
| `POST /config/battery` | Battery reserve settings, when the application has access. |

## Jobs

Periodic work is a row in the `jobs` table with its next run time and state.

| Job | Does | Next run |
| --- | --- | --- |
| `prune` | Deletes samples older than 90 days and inverter history older than 180. | Next station midnight |
| `gap` | Refills a hole in the samples from Deye's history; gives up after 24 h. | Hourly while pending |
| `settle` | Re-reads yesterday's totals after midnight and once more after 08:00. | Hourly until done |
| `month` | Compares last month with Deye's month list on days 2–8 after 09:00. | Hourly until done |
| `battery` | Battery health over 60 days. | Every 6 h |
| `batteryConfig` | Reads the battery reserve settings. | Daily |

## Storage

All tables live in the object's SQLite database and are created by ordered migrations.

| Table | Contents |
| --- | --- |
| `samples` | Minute samples: power, charge, grid voltage. 90 days. |
| `daily` | Station-local energy totals and outage minutes. Kept forever. |
| `grid_spans` | Stretches of known grid state (`start`, `end`, `on_grid`). Kept forever. |
| `device_samples`, `device` | Inverter history (180 days), the latest snapshot, battery channels seen, battery settings. |
| `reading`, `health` | The latest building reading; collection health and caches. |
| `jobs` | Periodic work. |
| `deye_auth`, `auth`, `settings` | Deye token and sign-in backoff; session epoch and PIN guard; operator settings. |
| `alert_state`, `alert_outbox` | Alert baselines; pending and recent Telegram deliveries. |

The database is bound to its station and time zone; a mismatch fails every request. Imports fill gaps without replacing stored readings and rebuild grid state from the earliest imported sample.

## Live data

`GET /api/live` upgrades to a WebSocket. The station sends a `snapshot` (status and all of today) on connect and when the client sends `resync`, a `tick` (status, the samples stored from that minute on, today's grid spans and totals) after each collection, and a `day` when an import changed today. The client asks for a resync when a tick names another date, after reconnecting, and when the page comes back to the foreground. It reconnects with backoff from 1 s to 30 s and closes the socket after a minute in the background. `GET /api/status` returns the same status and day over plain HTTP.

## Access

- **Public:** `GET /api/live`, `GET /api/status`, `GET /api/history`. Anyone with the dashboard URL can read building data.
- **Operator:** a signed session (PIN) for inverter reads, settings, events, health, manual polling, imports, exports and purges. Unknown API paths answer 401 until signed in.
- **Telegram:** the webhook verifies its secret first. The private menu shows the same building data as the dashboard. The group card answers only in its configured private group and shows the charge to the person who pressed. Alerts go to the configured user IDs in private chats; Telegram retries stop two hours after an alert was recorded.

## Source map

| Path | Responsibility |
| --- | --- |
| [`src/worker/index.ts`](src/worker/index.ts) | Worker: routing, cron watchdog, exports `Station`. |
| [`src/worker/station/Station.ts`](src/worker/station/Station.ts) | The Durable Object shell: storage, alarm, WebSockets. |
| [`src/worker/station/tick.ts`](src/worker/station/tick.ts), [`collect.ts`](src/worker/station/collect.ts), [`observe.ts`](src/worker/station/observe.ts) | One collection cycle. |
| [`src/worker/station/grid.ts`](src/worker/station/grid.ts) | Grid spans, outage minutes per day, events. |
| [`src/worker/station/jobs/`](src/worker/station/jobs/) | The job runner and each job. |
| [`src/worker/station/history.ts`](src/worker/station/history.ts) | Day, month and year reads; imports; export and import of tables; purge. |
| [`src/worker/station/routes.ts`](src/worker/station/routes.ts), [`session.ts`](src/worker/station/session.ts) | HTTP API, access policy, PIN and sessions. |
| [`src/worker/station/live.ts`](src/worker/station/live.ts), [`alerts.ts`](src/worker/station/alerts.ts) | Live messages; Telegram alerts. |
| [`src/worker/deye/`](src/worker/deye/) | Deye client (auth, relay, timeouts) and API calls. |
| [`src/worker/telegram/`](src/worker/telegram/) | Bot API calls, webhook, messages. |
| [`src/client/`](src/client/) | Live socket, screen models, charts, UI. |
| [`src/shared/`](src/shared/) | Telemetry types, power calculations, calendar, locale catalogs. |

Station modules take a small synchronous `Sql` interface; tests run them on Node's built-in SQLite.

## Languages

Ukrainian and English use the same components. The browser stores its language choice; changing it re-renders messages, charts and diagnostics without reloading data. Login responses carry an error code and retry interval, and the dashboard renders the message in the selected language. The Telegram bot uses Ukrainian.

To add a language, extend [`localeSettings`](src/shared/locales/config.ts), add a [dashboard catalog](src/client/i18n/), and translate the [shared catalogs](src/shared/locales/). `VITE_APP_LOCALE` sets the build default and the installable app's manifest language, not the calendar or the user's saved choice. `VITE_APP_SHORT_NAME` overrides the home-screen label; keep a building-specific value in an ignored `.env.local`.
