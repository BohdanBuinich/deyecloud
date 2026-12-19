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

3. Run `npm run dev`. Open [http://127.0.0.1:5174](http://127.0.0.1:5174), select **Інвертор**, enter the PIN, and press **Опитати Deye зараз**. Compare the observation time and charge with Deye Cloud.
4. Open a private window. Confirm **Зараз** and **Історія** are public, and **Інвертор** requires a PIN.

The local Worker uses a separate D1 database. Cron does not run automatically in development. Opening or refreshing a page does not collect data; the manual poll contacts Deye but does not deploy anything.

## Deploy to Cloudflare

1. Run `npx cf auth login` and `npx cf auth whoami` to confirm the Cloudflare account.
2. Create `.env.vars` from the same [template](.dev.vars.example) used for local development. Set `WORKER_URL` to the public HTTPS dashboard origin and set the production `APP_PIN`. Both `.env.vars` and `.dev.vars` are ignored by Git.
3. Check the Deye station and D1 binding in [`cloudflare.config.ts`](cloudflare.config.ts). The building Worker uses the `deye-monitor-building` database and a five-minute collection schedule.
4. Run `npm run deploy:check` to validate `.env.vars` and build a dry-run deployment. Run `npm run deploy` to publish. The release runs the quality checks, uploads the Worker and configured secrets, and verifies the dashboard, operator login, and Telegram webhook.

Use `npm run tail` for Worker logs. Production uses [Cloudflare Worker secrets](https://developers.cloudflare.com/workers/configuration/secrets/) from `.env.vars`. The deploy command updates the supplied secrets and retains existing Cloudflare secrets that are omitted.

## Station time zone

The default Deye endpoint is EU. If your Deye account is in another region, set `DEYE_BASE_URL` in `cloudflare.config.ts` to that region's `/v1.0` endpoint. Organization accounts can add `DEYE_COMPANY_ID` to `.env.vars` when needed.

The default calendar is `Europe/Kyiv`. Check that it agrees with Deye's station calendar, especially at midnight and during a daylight-saving transition. If you change it before setup, align `SITE_TIME_ZONE` on the Worker and `VITE_SITE_TIME_ZONE` for the dashboard build. Do not rebind an existing database to a different station or time zone.

## History and diagnostics

The dashboard never retrieves history from Deye in the background. Previously cached intraday readings remain visible only to signed-in operators, and only when no regular samples exist for that day. An operator can explicitly `POST /api/_backfill?from=YYYY-MM-DD&to=YYYY-MM-DD` within the 90-day sample window. Use `nextFrom` to continue and `retryFrom` to retry failed days.

`POST /api/_refresh_month?month=YYYY-MM` compares daily totals. Add `confirm=1` only after reviewing the differences. An authenticated `GET /api/_health` reports collection and observation times and the last error. Check it or the Worker logs if readings stop.

If the Worker receives a non-JSON Deye CDN block, `DEYE_RELAY_URL` can point to an HTTPS relay you control. The relay handles Deye authentication traffic; do not use a third-party relay.

## Optional Telegram bot

Create a bot with `@BotFather` and keep Privacy Mode enabled. Add its token and webhook secret to `.env.vars`. Deploy derives the webhook from `WORKER_URL` and registers the private commands. Run `npm run telegram:webhook` to repeat registration on an existing deployment.

| Variable | Value |
| --- | --- |
| `TELEGRAM_BUILDING_BOT_TOKEN` | Token from BotFather. |
| `TELEGRAM_BUILDING_WEBHOOK_SECRET` | Independent random secret, for example one from `openssl rand -hex 32`. |
| `TELEGRAM_ALERT_USER_IDS` | Add this comma-separated list of positive Telegram user IDs when enabling private alarms. |
| `TELEGRAM_BUILDING_STATISTICS_URL` | Optional HTTPS dashboard URL. The private menu defaults to the webhook's site. |
| `TELEGRAM_BUILDING_GROUP_ID` | Optional negative chat ID for the existing group status card. |

Open the bot in Telegram and press **Start**. The private menu shows the building's grid status and battery readings. Anyone can use the menu to see the same building data as the public dashboard. Ask each intended alarm recipient to send `/id` after starting the bot, then put the IDs in `TELEGRAM_ALERT_USER_IDS`. `/id` also shows whether that account is on the list. Leave the webhook accessible if you use Cloudflare Access.

The five-minute scheduled poll sends a DM when fresh charge falls below the dashboard's low-charge setting or a new active Deye fault is observed. The first observations establish the starting state silently. A low-battery warning can fire again once charge climbs 3 percentage points above the threshold. Telegram retries are limited to two hours after an alert is recorded.

To post the existing on-demand card, add the bot to the private residents' group, provide `TELEGRAM_BUILDING_GROUP_ID` in `.env.vars`, deploy, then run `npm run telegram:card`. The statistics button uses `WORKER_URL` unless you set `TELEGRAM_BUILDING_STATISTICS_URL`.

Pin the card. The charge button replies only to the person who presses it. Automatic alerts are delivered to private chats.
