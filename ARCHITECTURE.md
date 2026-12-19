# Architecture

[Overview](README.md) · [Deployment](DEPLOY.md)

One Worker monitors one configured Deye station. React renders the dashboard, Hono handles HTTP, and Cloudflare D1 stores measurements. The Worker never needs a Deye connection to render a dashboard screen.

```mermaid
flowchart TD
    Cron["Cron or operator poll"] --> Collect["Telemetry collection"]
    Collect --> Deye["Deye Open API v1.0"]
    Collect --> Store[("D1")]
    Visitor["Public dashboard"] --> Read["HTTP read models"]
    Operator["Signed-in operator"] --> Read
    Bot["Telegram status menu"] --> Read
    Read --> Store
    Collect --> Alerts["Telegram alerts"]
    Alerts <--> Store
```

## Collection

The Worker runs every two minutes; Deye publishes a new reading about every minute, and the slower schedule keeps the Worker within the Free plan. Each run reads station power and daily energy separately from the inverter measurements. The device inventory identifies the inverter; the same device response supplies its live power, phase readings, and diagnostic snapshot. Device history is sampled roughly every fifteen minutes.

A run is sized for the Free plan's 10 ms of CPU. It reads its collection state from `meta` in one query and the last two hours of samples in another; it reads three days only when the stored summary is more than an hour old. The sample, the building summary, and the day's outage minutes are written in one batch. D1 computes outage minutes with SQL window functions, so per-sample rows do not enter the Worker. Periodic work runs one task per run, in turn: retrying a data gap, settling yesterday's totals, checking last month, the six-hourly battery analysis, and the daily battery settings. A failed battery settings request is cached for a day as well. A detected gap is filled immediately from Deye's history.

The [EU Swagger reference](https://eu1-developer.deyecloud.com/v2/api-docs) describes the `/v1.0` API. The Worker uses only these operations:

| Deye endpoint | Purpose |
| --- | --- |
| `POST /account/token` | Obtain a bearer token. The Worker hashes the account password before sending it. |
| `POST /station/latest` | Read the station's current measurements. |
| `POST /station/history` | Read intraday frames and daily energy totals. |
| `POST /station/device` | List the configured station's devices. |
| `POST /device/latest` | Read inverter measurements; batches contain at most ten device serial numbers. |
| `POST /station/alertList` | Read the inverter's reported alarms. |
| `POST /config/battery` | Read the battery reserve settings when the application has access. |

The adapter normalizes offset-bearing timestamps and Unix seconds or milliseconds to Unix seconds. For power and charge, it uses inverter readings when available and station readings as a fallback. Sources more than five minutes apart are not combined. The oldest contributing timestamp bounds freshness. Missing power stays `null`; a measured zero stays zero. Neither a missing timestamp nor a stale measurement can create a fresh history point.

Grid presence uses the highest reported phase voltage when available. The 150 V threshold detects presence; it is not a voltage quality limit. When no voltage is available, power flow can provide evidence in a backup-only installation. Outage summaries count known intervals separately from gaps.

## Storage

| D1 table | Contents |
| --- | --- |
| `samples` | Time-stamped power, charge, and grid voltage. Kept for 90 days. |
| `daily` | Station-local energy totals and outage coverage. Retained when intraday data expires. |
| `device_samples` | Inverter measurements for trends. Kept for 180 days. |
| `meta` | Latest snapshots, collection state, configuration, and session revocation state. |
| `telegram_alert_delivery` | Pending Telegram deliveries and recent delivery records, keyed by event and recipient. |

The Worker adds missing columns without replacing existing tables. A D1 database is bound to its station and time zone; mismatches are rejected. Historical imports fill gaps without replacing existing intraday readings. Daily totals are matched by station-local date. Check Deye's reporting calendar before collecting or backfilling.

## Access

- **Public:** `GET /api/building/status` and `GET /api/history` read building data from D1. Anyone with the dashboard URL can see it. The dashboard keeps today's samples in memory: its status request each minute passes the newest sample it holds (`day`, `after`, `rev`) and receives only newer samples, or the whole day after a history import changed the stored revision.
- **Operator:** A signed session is required for inverter reads, settings, diagnostics, manual polling, and history imports. Only scheduled collection and explicit operator commands contact Deye.
- **Telegram:** The webhook verifies its secret before handling commands or callbacks. The private menu reads the same stored building measurements as the dashboard. The optional group card answers only in its configured group and shows the charge to the person who pressed the button. Scheduled alerts go to the configured Telegram user IDs in private chats.

The scheduled poll tracks new battery and Deye fault observations. It writes notification state and pending deliveries together in D1, then claims and sends each delivery separately. Normal polling and retry runs share the same event and recipient keys. A Telegram timeout after the service accepted a message can result in a duplicate on retry.

## Source map

| Path | Responsibility |
| --- | --- |
| [`src/worker/index.ts`](src/worker/index.ts), [`http.ts`](src/worker/http.ts) | Worker entry point, routes, and access policy. |
| [`src/worker/session.ts`](src/worker/session.ts) | PIN attempts, signed sessions, and revocation. |
| [`src/worker/deye.ts`](src/worker/deye.ts), [`deyeHttp.ts`](src/worker/deyeHttp.ts) | Deye response normalization, authentication, and transport. |
| [`src/worker/collector/`](src/worker/collector/), [`device.ts`](src/worker/device.ts) | Collection, observation provenance, outage minutes, periodic upkeep, and device snapshots. |
| [`src/worker/historySync.ts`](src/worker/historySync.ts), [`readings.ts`](src/worker/readings.ts) | Historical imports and stored projections for the dashboard. |
| [`src/worker/schema.ts`](src/worker/schema.ts) | Schema initialization and database scope. |
| [`src/client/`](src/client/) | API client, screen models, charts, and UI. |
| [`src/client/i18n/`](src/client/i18n/) | React Intl messages, language selection, and typed message IDs. |
| [`src/shared/`](src/shared/) | Common telemetry types, power calculations, calendar, and locale catalogs. |

## Languages

Ukrainian and English use the same components. The browser stores its language choice; changing it re-renders messages, charts, and diagnostics without reloading data. Login responses carry an error code and retry interval, and the dashboard renders the message in the selected language. The Telegram bot uses Ukrainian.

To add a language, extend [`localeSettings`](src/shared/locales/config.ts), add a [dashboard catalog](src/client/i18n/), and translate the [shared catalogs](src/shared/locales/). React Intl handles message interpolation and plurals; the browser's `Intl` APIs format numbers and dates. `VITE_APP_LOCALE` sets the build default and the installable app's manifest language, not the calendar or the user's saved choice. `VITE_APP_SHORT_NAME` overrides the home-screen label; keep a building-specific value in an ignored `.env.local`.
