# Architecture

[Project overview](README.md) · [Deployment guide](DEPLOY.md)

One deployment monitors one Deye Cloud station. The dashboard is a React app built with Vite; its Hono API runs in a Cloudflare Worker and uses D1 for storage. The local development server runs the Worker and a separate local D1 instance.

## Data flow

```mermaid
flowchart TD
    accTitle: Deye Solar Monitor data flow
    accDescr: The Worker polls Deye Cloud and stores readings in D1. Visitors and operators use the Worker API. An optional Telegram callback reads existing battery status through the Worker.
    Visitor["Public dashboard"] -->|Battery and history| Worker["Cloudflare Worker"]
    Operator["Signed-in operator"] -->|Settings, diagnostics, manual poll| Worker
    Telegram["Telegram callback (optional)"] -->|Check charge| Worker
    Worker -->|Polls the station| Deye["Deye Cloud API"]
    Worker <-->|Reads and stores| D1[("D1 database")]
```

1. In production a Worker cron runs every five minutes. It collects readings from the Deye Cloud API for the configured station. An operator can also trigger a poll manually.
2. The Worker stores the latest valid building snapshot and updates sample history and daily energy totals in D1. It uses the upstream observation time to distinguish fresh readings from stale ones.
3. The public dashboard reads the battery snapshot and history from D1 through the Worker. Opening the public view does not trigger a live poll of Deye Cloud.

The station uses the `Europe/Kyiv` calendar by default. Time-series samples use timestamps, while daily rows use station-local dates. The Worker binds a dedicated D1 database to the configured station and time zone, so changing either does not silently reinterpret the data. See [Station time zone](DEPLOY.md#station-time-zone) for setup precautions.

## Access boundaries

| Caller | Access |
| --- | --- |
| **Visitor** | Read-only battery status and energy history through `GET /api/building/status`, `GET /api/history`, and `GET /api/totals`. No PIN required. |
| **Operator** | Signs in with `APP_PIN`. The Worker uses `SESSION_SECRET` to sign the session cookie. Settings, diagnostics, and manual polling require an operator session. |
| **Telegram** | Optional `POST /api/telegram/building` webhook. After validating its secret and the private group, the Worker reads the stored battery status and answers only the callback sender. The statistics button is a direct link to the public dashboard. |

Deye credentials, the operator PIN, and bot secrets stay on the server. The public battery and history data is intentionally visible to anyone with the deployment URL. Use HTTPS for the deployed Worker.

## Storage

- `samples` holds timestamped measurements for time-series history.
- `daily` holds energy summaries grouped by station-local date.
- `meta` holds the database scope, the latest building snapshot, state such as settings and cache entries, and the schema version.

The Worker initializes and updates the schema on first use. The deployment [does not copy local D1 data to Cloudflare](DEPLOY.md#deploy-to-cloudflare).

## Source map

| Path | Responsibility |
| --- | --- |
| [`src/App.tsx`](src/App.tsx) | Dashboard views and visitor/operator UI. |
| [`src/worker/index.ts`](src/worker/index.ts) | Hono routes, authentication, polling, and D1. |
| [`src/worker/deye.ts`](src/worker/deye.ts) | Deye Cloud requests and station history. |
| [`src/worker/buildingTelegram.ts`](src/worker/buildingTelegram.ts) | Optional Telegram callback handler. |
| [`site/build.mjs`](site/build.mjs) | Static documentation builder for GitHub Pages, separate from the Worker. |

## Adding a locale

Add the locale ID and presentation settings in [`src/locales/config.ts`](src/locales/config.ts). `AppLocale` is derived from `localeSettings`. Add translations to the typed `localized({ uk, ... })` catalogs under `src/locales/`; missing entries fall back to Ukrainian. Set `VITE_APP_LOCALE` at build time to select a supported locale. Only Ukrainian ships today, with no language picker or English or Russian translations.

Locale controls presentation, not the station calendar. `Europe/Kyiv` remains the default time zone for observation times and energy history regardless of the interface locale.

## Documentation site

GitHub renders these Markdown guides directly. GitHub Pages renders the same files with Marked, Mermaid, and a responsive stylesheet; it does not connect to Deye Cloud, D1, or the dashboard.

With Node.js 22.12 or newer, build or test the documentation from the repository root:

```sh
npm ci --prefix site --ignore-scripts
npm run build --prefix site
npm test --prefix site
```

The generated site is in `site/_site/`.
