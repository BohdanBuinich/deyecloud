# Deployment

[Overview](README.md) · [Architecture](ARCHITECTURE.md)

## Run locally

1. Install Node.js 22.19 or newer. Install dependencies and create the local configuration if it does not exist.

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

3. Run `npm run dev` and open [http://127.0.0.1:5174](http://127.0.0.1:5174). The local station collects from a mock Deye ([`mock/`](mock/)) with a made-up building, so the Deye values in `.dev.vars` may be placeholders. To work against the real Deye, run `DEYE_BASE_URL=https://eu1-developer.deyecloud.com/v1.0 npm run dev` with real values. The station starts collecting within a second of its first request and then every minute; **Зараз** updates without a reload.
4. Select **Інвертор**, enter the PIN, and compare the observation time and charge with Deye Cloud. Open a private window and confirm **Зараз** and **Історія** are public and **Інвертор** requires the PIN.

The local station keeps its own SQLite storage under `.cloudflare/state`. Delete that folder to start over.

## Deploy to Cloudflare

1. Run `npx cf auth login` and `npx cf auth whoami` to confirm the Cloudflare account.
2. Create `.env.vars` from the same [template](.dev.vars.example). Set `WORKER_URL` to the public HTTPS dashboard origin and set the production `APP_PIN`. Both `.env.vars` and `.dev.vars` are ignored by Git.
3. Check [`cloudflare.config.ts`](cloudflare.config.ts): the Worker exports the `Station` Durable Object with SQLite storage, and its cron runs every 30 minutes only to restart a lost alarm.
4. Run `npm run deploy:check` to validate `.env.vars` and build a dry-run deployment. Run `npm run deploy` to publish. The release runs the quality checks, uploads the Worker and configured secrets, and verifies the dashboard, operator login and Telegram webhook.

Use `npm run tail` for logs. The deploy command updates the supplied secrets and keeps existing Cloudflare secrets that are omitted.

### Free plan

One station fits the Workers Free plan. Measured in production: one alarm a minute (about 1,440 requests a day of 100,000), each taking about 6 ms of CPU and 0.1 s of wall time; about 105 rows read and 10 written per collection (about 150,000 of 5 million and 13,000 of 100,000 a day). Every collection logs its row counts, so the observability logs show these numbers at any time. Each open dashboard holds one WebSocket; messages to it do not count as requests.

## Station time zone

The default Deye endpoint is EU. For another region set `DEYE_BASE_URL` in `cloudflare.config.ts` to that region's `/v1.0` endpoint. Organization accounts can add `DEYE_COMPANY_ID` to `.env.vars`.

The default calendar is `Europe/Kyiv`. Check that it agrees with Deye's station calendar, especially at midnight and during a daylight-saving change. If you change it before setup, align `SITE_TIME_ZONE` on the Worker and `VITE_SITE_TIME_ZONE` for the dashboard build. A station's storage is bound to its station ID and time zone; it refuses requests after either changes.

## Operator API

All of these need the operator session cookie from `POST /api/login`.

| Request | Does |
| --- | --- |
| `GET /api/_health` | Current problems, collection time, last error, Deye sign-in backoff, whether alerts reach anyone, and every job's state. |
| `POST /api/_poll` | Collects now; at most once a minute. |
| `POST /api/_backfill?from=YYYY-MM-DD&to=YYYY-MM-DD` | Refills up to 31 days inside the 90-day sample window from Deye's history. |
| `POST /api/_refresh_month?month=YYYY-MM` | Compares stored day totals with Deye's month list. Add `confirm=1` to store Deye's figures after reviewing the differences. |
| `POST /api/_purge?from=&to=` | Counts samples and inverter history in a window of Unix seconds (up to 31 days); add `confirm=1` to delete them. Day totals are kept. |
| `GET /api/_export?table=` | Streams a table as NDJSON: `samples`, `daily`, `device_samples`, `settings` or `channels`. |
| `POST /api/_import?table=` | Stores NDJSON rows from an export. Existing samples are kept; only their empty fields are filled. |
| `POST /api/_logout_all` | Signs every device out. |

`GET /api/ping` needs no session: it answers 200 while collection works and 503 with the problems' kinds (`collection`, `frozen`, `stalled`) when it does not. Point a free outside uptime monitor at it every 5 minutes; it is the only check that notices a station whose alarm stopped, and it costs about 300 requests a day.

If Deye answers with a non-JSON CDN block, `DEYE_RELAY_URL` can point to an HTTPS relay you control ([`scripts/deye-relay.mjs`](scripts/deye-relay.mjs)). Do not use a third-party relay.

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
