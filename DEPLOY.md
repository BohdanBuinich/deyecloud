# Deployment

[Overview](README.md) · [Architecture](ARCHITECTURE.md)

## Run locally

1. Install Node.js 24.2 or newer. Install dependencies and create the local configuration if it does not exist.

   ```sh
   npm ci
   test -f .dev.vars || install -m 600 .dev.vars.example .dev.vars
   ```

2. Fill in [`.dev.vars`](.dev.vars.example). In the [Deye developer portal](https://developer.deyecloud.com/), enable **Station Monitoring** and **Device Monitoring**. Do not enable control permissions.

   | Variable | Value |
   | --- | --- |
   | `DEYE_APP_ID`, `DEYE_APP_SECRET` | Credentials for the developer application. |
   | `DEYE_EMAIL`, `DEYE_PASSWORD` | Deye account with access to the station. |
   | `DEYE_STATION_ID` | The numeric **Plants ID** in **Plant List → your plant → Basic Info**. Not the inverter serial number. |
   | `APP_PIN` | A random 6–8 digit PIN for operators. Residents do not use it. |
   | `SESSION_SECRET` | An independent secret of at least 32 characters. Generate one with `openssl rand -hex 32`. |

3. Run `npm run dev` and open [http://127.0.0.1:5174](http://127.0.0.1:5174). The local station collects from a mock Deye ([`mock/`](mock/)) with a made-up building, so the Deye values in `.dev.vars` may be placeholders. To work against the real Deye, run `DEYE_BASE_URL=https://eu1-developer.deyecloud.com/v1.0 npm run dev` with real values. The station starts collecting within a second of its first request and then with each new reading; the **Now** screen updates without a reload. The mock building has no mains 06:00–08:00 and 18:00–22:00 Kyiv time; to see an outage at another hour, set the hours, e.g. `MOCK_OUTAGES=0-3,18-22 npm run dev`.
4. Select **Inverter**, enter the PIN, and compare the observation time and charge with Deye Cloud. Open a private window and confirm **Now** and **History** are public and **Inverter** requires the PIN.

The local station keeps its own SQLite storage under `.cloudflare/state`. Delete that folder to start over. The mock inverter includes one resolved F13 alarm from the previous Kyiv calendar day. Its trend history fills as the local station collects readings.

## Deploy to Cloudflare

1. Run `npx cf auth login` and `npx cf auth whoami` to confirm the Cloudflare account.
2. Create `.env.vars` from the same [template](.dev.vars.example). Set `WORKER_URL` to the public HTTPS dashboard origin and set the production `APP_PIN`. Both `.env.vars` and `.dev.vars` are ignored by Git.
3. Check [`cloudflare.config.ts`](cloudflare.config.ts): the Worker exports the `Station` Durable Object with SQLite storage, and its cron runs every 30 minutes only to restart a lost alarm.
4. Run `npm run deploy:check` to validate `.env.vars` and build a dry-run deployment. Run `npm run deploy` to publish. The release runs the quality checks, builds under a new build id (UTC time and commit), uploads the Worker and configured secrets, waits until the page and its files are served and `/api/ping` answers with that id in `X-App-Build` (the previous build answers for a minute or so), and then verifies the dashboard, operator sign-in and Telegram webhook. If a check after the upload fails, it prints how to roll back.

Use `npm run tail` for logs. The deploy command updates the supplied secrets and keeps existing Cloudflare secrets that are omitted.

### Roll back

A release may change the storage, and an older build then finds tables and columns missing. The latest changes are migrations 6 and 7 in [`schema.ts`](src/worker/station/storage/schema.ts). Migration 6 replaces the table of wrong PINs and drops four unused columns; 7 only adds storage for pauses in calling Deye. A build from before them still collects and serves residents on the upgraded storage, but the operator cannot sign in. Fix forward when you can; roll back to restore the public screens.

1. `npx cf workers deployments list --worker deyecloud-building` lists recent deployments and their version ids.
2. `npx cf workers deployments create --worker deyecloud-building --strategy percentage --versions '[{"version_id":"<previous id>","percentage":100}]'` sends all traffic back to that version.
3. Check `X-App-Build` on `/api/ping`. Open pages reload once when they see the other build.

### Backups

`npm run backup` signs in with `APP_PIN` from `.env.vars` and saves every exportable table as NDJSON under `backups/<time>/` (ignored by Git). The building's history is private: keep backups off this public repository. `npm run backup -- restore backups/<time>` sends a backup back in parts under the import limit; stored samples are kept and only missing rows are added. Cloudflare also keeps 30 days of point-in-time recovery for Durable Object storage, but outage spans and day totals are kept for ever and exist only there, so take a backup now and then.

### Free plan

One station fits the Workers Free plan: 100,000 requests, 5 million rows read and 100,000 rows written a day. Measured in the Workers runtime by the tests ([`budget.worker.test.ts`](src/worker/station/live/budget.worker.test.ts), [`battery.worker.test.ts`](src/worker/station/jobs/battery.worker.test.ts)):

| Work | Rows read | Rows written | A day |
| --- | --- | --- | --- |
| One collection, mains on / off | 79 / 123 | 11 | 1,440 alarms: about 130,000 read and 17,000 written with the alarm itself |
| A page connecting with today saved | 5 | 0 | most connects |
| A page connecting with nothing saved | about 1,200 at 20 h of samples | 0 | first visits |
| Battery analysis | about 29,000 | 0 | once |

Every collection logs one line, `{"tick":{"outcome","rowsRead","rowsWritten","bytes","sockets","ms"}}`: whether it stored a new sample, saw the one already stored, found Deye's reading frozen or failed; its storage use; the open pages; and its wall time. The observability logs show production's numbers at any time. Each open dashboard holds one WebSocket; messages to it do not count as requests. A request is one alarm, one page load's API calls or one socket connect.

## Station time zone

The default Deye endpoint is EU. For another region set `DEYE_BASE_URL` in `cloudflare.config.ts` to that region's `/v1.0` endpoint. Organization accounts can add `DEYE_COMPANY_ID` to `.env.vars`.

The default calendar is `Europe/Kyiv`. Check that it agrees with Deye's station calendar, especially at midnight and during a daylight-saving change. If you change it before setup, align `SITE_TIME_ZONE` on the Worker and `VITE_SITE_TIME_ZONE` for the dashboard build. A station's storage is bound to its station ID and time zone; it refuses requests after either changes.

## Operator API

All of these need the operator session cookie from `POST /api/login`.

| Request | Does |
| --- | --- |
| `GET /api/_health` | Current problems, collection time, last error, Deye sign-in backoff, and every job's state. |
| `POST /api/_poll` | Collects now; at most once a minute. |
| `POST /api/_backfill?from=YYYY-MM-DD&to=YYYY-MM-DD` | Refills up to 31 days inside the 90-day sample window from Deye's history. |
| `POST /api/_refresh_month?month=YYYY-MM` | Compares stored day totals with Deye's month list. Add `confirm=1` to store Deye's figures after reviewing the differences. |
| `POST /api/_purge?from=&to=` | Counts samples and inverter history in a window of Unix seconds (up to 31 days); add `confirm=1` to delete them. Day totals are kept. |
| `GET /api/_export?table=` | Streams a table as NDJSON: `samples`, `daily`, `device_samples`, `settings` or `channels`. |
| `POST /api/_import?table=` | Stores NDJSON rows from an export, at most 16 MB a request. Existing samples are kept; only their empty fields are filled. A malformed row is named in a 400 answer and nothing of its request is stored. |
| `POST /api/_logout_all` | Signs every device out. |

`GET /api/ping` needs no session: it answers 200 while collection works and 503 with the problems' kinds (`collection`, `frozen`, `stalled`) when it does not. Point a free outside uptime monitor at it every 5 minutes; it is the only check that notices a station whose alarm stopped, and it costs about 300 requests a day.

If Deye answers with a non-JSON CDN block, `DEYE_RELAY_URL` can point to an HTTPS relay you control ([`scripts/relay.ts`](scripts/relay.ts)). It forwards only the calls the Worker makes, never a control command. Do not use a third-party relay.

## Optional Telegram bot

Create a bot with `@BotFather` and keep Privacy Mode enabled. Add its token and webhook secret to `.env.vars`. Deploy derives the webhook from `WORKER_URL` and registers the private commands. Run `npm run telegram:webhook` to repeat registration on an existing deployment.

| Variable | Value |
| --- | --- |
| `TELEGRAM_BUILDING_BOT_TOKEN` | Token from BotFather. |
| `TELEGRAM_BUILDING_WEBHOOK_SECRET` | Independent random secret, for example from `openssl rand -hex 32`. |
| `TELEGRAM_ALERT_USER_IDS` | Comma-separated positive Telegram user IDs that receive private alerts. |
| `TELEGRAM_BUILDING_STATISTICS_URL` | Optional HTTPS dashboard URL. The private menu defaults to the webhook's site. |
| `TELEGRAM_BUILDING_GROUP_ID` | Optional negative chat ID for the group status card. |

Open the bot in Telegram and press **Start**. The private menu shows the building's grid status and battery. Anyone can use it to see the same data as the public dashboard. Ask each intended alert recipient to send `/id` after starting the bot, then add the IDs to `TELEGRAM_ALERT_USER_IDS`. `/id` also shows whether that account is on the list. Leave the webhook reachable if you use Cloudflare Access.

The station sends a private message when a fresh charge reading falls below the dashboard's low-charge setting, when a new active Deye fault appears, and when collection has failed or the readings have been frozen for 15 minutes (and again when that ends). The first readings set the starting state silently. A low-battery warning can fire again once charge climbs 3 percentage points above the threshold. Telegram retries stop two hours after an alert was recorded.

To post the group card, add the bot to the private residents' group, set `TELEGRAM_BUILDING_GROUP_ID` in `.env.vars`, deploy, then run `npm run telegram:card`. Pin the card. Its charge button answers only the person who presses it.
