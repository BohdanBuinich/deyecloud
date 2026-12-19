# Deployment

[Overview](README.md) · [Architecture](ARCHITECTURE.md)

## Run locally

1. Install Node.js 22 or newer. Install dependencies and create the local configuration if it does not exist:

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

1. Run `npx wrangler login` and `npx wrangler whoami`. Confirm the Cloudflare account you intend to use.
2. Check the station and time zone below. Use a D1 database dedicated to that station. The default binding is `DB` and the default database name is `deye-monitor-building`.
3. Run `npm run setup`. It finds or creates the named D1 database, updates `wrangler.jsonc`, uploads configured secrets, and deploys. It does not transfer the local database.
4. Open the deployed HTTPS URL. Run one manual poll, verify the public and operator views, and confirm that scheduled readings appear.

Use `npm run deploy` for later releases and `npm run tail` for Worker logs. Keep `.dev.vars` out of Git. Set production credentials through [Worker secrets](https://developers.cloudflare.com/workers/configuration/secrets/).

## Station time zone

The default Deye endpoint is EU. Set `DEYE_BASE_URL` to the `/v1.0` endpoint for your account region if it differs. Personal accounts omit `DEYE_COMPANY_ID`; set it only for an organization account that needs it.

The default calendar is `Europe/Kyiv`. Check that it agrees with Deye's station calendar, especially at midnight and during a daylight-saving transition. If you change it before setup, align `SITE_TIME_ZONE` on the Worker and `VITE_SITE_TIME_ZONE` for the dashboard build. Do not rebind an existing database to a different station or time zone.

## History and diagnostics

The dashboard never retrieves history from Deye in the background. Previously cached intraday readings remain visible only to signed-in operators, and only when no regular samples exist for that day. An operator can explicitly `POST /api/_backfill?from=YYYY-MM-DD&to=YYYY-MM-DD` within the 90-day sample window. Use `nextFrom` to continue and `retryFrom` to retry failed days.

`POST /api/_refresh_month?month=YYYY-MM` compares daily totals. Add `confirm=1` only after reviewing the differences. An authenticated `GET /api/_health` reports collection and observation times and the last error. Check it or the Worker logs if readings stop.

If the Worker receives a non-JSON Deye CDN block, `DEYE_RELAY_URL` can point to an HTTPS relay you control. The relay handles Deye authentication traffic; do not use a third-party relay.

## Optional Telegram bot

Create a bot with `@BotFather`, keep Privacy Mode enabled, and add it to the private residents' group. Set `TELEGRAM_BUILDING_BOT_TOKEN`, `TELEGRAM_BUILDING_GROUP_ID`, and a random `TELEGRAM_BUILDING_WEBHOOK_SECRET` as Worker secrets. The group ID includes the leading minus sign.

After deployment, register the webhook and post the card using the same values in your ignored `.dev.vars`:

```sh
TELEGRAM_BUILDING_WEBHOOK_URL=https://monitor.example.org/api/telegram/building \
  node --env-file=.dev.vars scripts/setup-building-telegram.mjs webhook
TELEGRAM_BUILDING_STATISTICS_URL=https://monitor.example.org/ \
  node --env-file=.dev.vars scripts/setup-building-telegram.mjs card
```

Pin the card. The charge button replies only to the person who presses it; the statistics button opens the public dashboard. Leave the public routes and the webhook reachable if you use Cloudflare Access.
