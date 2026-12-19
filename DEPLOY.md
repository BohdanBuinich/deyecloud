# Deployment guide

[Project overview](README.md) · [Architecture](ARCHITECTURE.md)

Run the dashboard locally first. Then deploy it to Cloudflare and verify the public view before sharing its URL. Set up Telegram only if you need it.

## Run locally

1. Install **Node.js 22 or newer**. In the repository, install dependencies and create `.dev.vars` only if it doesn't already exist:

   ```sh
   npm ci
   test -f .dev.vars || install -m 600 .dev.vars.example .dev.vars
   ```

2. Fill in `.dev.vars` using the [example file](.dev.vars.example). Keep the real file out of Git. When creating the Deye developer application, select **Station Monitoring** and **Device Monitoring**. It does not need **Commission Control**.

   | Variable | Value |
   | --- | --- |
   | `DEYE_APP_ID` | Application ID from the [Deye Cloud developer portal](https://developer.deyecloud.com/). |
   | `DEYE_APP_SECRET` | The matching application secret. |
   | `DEYE_EMAIL` | The Deye Cloud account email with access to the station. |
   | `DEYE_PASSWORD` | The password for that account. |
   | `DEYE_STATION_ID` | In the Deye Cloud dashboard, open **Plant List → your plant → Basic Info → Plants ID**. Use that number, **not** the inverter serial number. |
   | `APP_PIN` | A random 6–8 digit PIN for operator sign-in, not for visitors. |
   | `SESSION_SECRET` | An independent random secret of at least 32 characters. For example, generate it with `openssl rand -hex 32`. |

   The configured `DEYE_BASE_URL` is the European API endpoint. Make sure the endpoint matches your Deye account region and that the station's history follows the `Europe/Kyiv` calendar. Read [the time-zone notes](#station-time-zone) before polling.

3. Run `npm run dev` and open [http://127.0.0.1:5174](http://127.0.0.1:5174). Choose **Вхід для оператора** (Operator sign-in) and enter the PIN.
4. In the same signed-in browser, open [the manual poll URL](http://127.0.0.1:5174/api/_poll). Return to the dashboard and compare the battery charge and observation time with Deye Cloud.
5. In a private browser window, confirm that the home and history views open without a PIN and that the manual poll is denied.

The Worker and D1 run locally without a Cloudflare login. The manual poll contacts the real Deye Cloud API, but it does not publish anything. Scheduled polling does not run automatically in this mode. Telegram settings are not needed for local verification.

## Deploy to Cloudflare

1. Run `npx wrangler login`, then `npx wrangler whoami` to confirm the intended Cloudflare account.
2. Use a fresh D1 database dedicated to this station and time zone. The default database name is `deye-monitor-building`, bound to the Worker as `DB`. Do not point the deployment at another station's database.
3. If installing Telegram now, add the three bot settings from [Optional Telegram bot](#optional-telegram-bot) to `.dev.vars`. Run `npm run setup`. It finds or creates the named D1 database, records its binding in `wrangler.jsonc`, uploads nonempty values from `.dev.vars` as Worker secrets, and builds and deploys the Worker. The Worker creates its tables on first use. Local data is not copied to production.
4. Open the HTTPS URL printed by Wrangler. Sign in as operator and verify a reading against Deye Cloud. Check that a private browser window can see battery charge and history without signing in, but cannot access settings, diagnostics, or manual polling. Check a daily total after Kyiv midnight before sharing the URL.

For subsequent releases, `npm run deploy` builds and redeploys the Worker. Use `npm run tail` for Worker logs, and manage credentials through [Cloudflare Worker secrets](https://developers.cloudflare.com/workers/configuration/secrets/). Keep credentials out of the repository and GitHub Pages.

## Station time zone

The app groups recorded energy by the station calendar, `Europe/Kyiv` by default. Check that Deye Cloud groups history at the same midnight boundary, including daylight-saving transitions. Changing a time-zone setting does not rebucket history that Deye Cloud already reports or that D1 has stored.

On first use the Worker records the station and time zone in an empty D1 database. It refuses to reuse the database with a different station or time zone, or to adopt an existing unbound database with readings. If you're moving history, verify its station and day boundaries first; the setup command doesn't migrate it.

## Optional Telegram bot

1. Create a dedicated bot with `@BotFather` and leave Privacy Mode enabled. Add the bot to the **private** residents' group and allow it to send messages. A group administrator can pin the card manually.
2. Set the following in `.dev.vars` and in Worker secrets. For an existing deployment, use `npx wrangler secret put <NAME>` or the Cloudflare dashboard.

   | Variable | Value |
   | --- | --- |
   | `TELEGRAM_BUILDING_BOT_TOKEN` | The token issued by `@BotFather`. |
   | `TELEGRAM_BUILDING_GROUP_ID` | The private group's numeric chat ID, including the leading minus sign. |
   | `TELEGRAM_BUILDING_WEBHOOK_SECRET` | A separate random secret using letters, digits, `_`, or `-`. |

3. Register the webhook and post the card. Replace `monitor.example.org` with your dashboard's HTTPS hostname:

   ```sh
   TELEGRAM_BUILDING_WEBHOOK_URL=https://monitor.example.org/api/telegram/building \
     node --env-file=.dev.vars scripts/setup-building-telegram.mjs webhook
   TELEGRAM_BUILDING_STATISTICS_URL=https://monitor.example.org/ \
     node --env-file=.dev.vars scripts/setup-building-telegram.mjs card
   ```

4. Pin the card and test both buttons. **Перевірити заряд** (Check charge) should display a Telegram alert only to the person who presses it; it is not a group message or an automatic alert. **Відкрити статистику** (Open statistics) should open the public dashboard without a PIN.

If you use Cloudflare Access, keep the public dashboard and its read APIs accessible without sign-in, and make `/api/telegram/building` reachable by Telegram. The Worker checks the [Telegram webhook secret](https://core.telegram.org/bots/api#setwebhook) and private group before answering.

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| No battery reading yet | Run a manual poll locally or check the deployed Worker logs. Verify the Deye account, endpoint region, station ID, and whether Deye Cloud has a recent reading. |
| History appears under the wrong day | Compare the station's history with Kyiv midnight. Check the time-zone setting and database binding before collecting more data. |
| Operator sign-in is unavailable | Check `APP_PIN`, `SESSION_SECRET`, and `DEYE_STATION_ID`. Visitors do not need a PIN. |
| The Telegram button does not respond | Check the Worker secrets, the private group ID, and that Telegram can reach the registered HTTPS webhook. |

If Deye blocks requests from the Worker and you use the relay fallback, set `DEYE_RELAY_URL` only to an HTTPS relay you control. The relay handles Deye API traffic, including authentication requests.
