# Deployment

[Overview](README.md) · [Architecture](ARCHITECTURE.md)

You need a [Cloudflare](https://dash.cloudflare.com/sign-up) account (the Free plan is enough), a Deye Cloud account with access to the station, and Node.js 24.2 or newer. To try the app first without any account, see [Get started](README.md#get-started).

## Publish the dashboard

1. **Create a Deye application.** In the [Deye developer portal](https://developer.deyecloud.com/), enable **Station Monitoring** and **Device Monitoring**. Leave the control permissions off.

2. **Fill in the production settings.** Copy the template and set the [required values](#settings).

   ```sh
   npm ci
   install -m 600 .dev.vars.example .env.vars
   ```

3. **Sign in to Cloudflare.**

   ```sh
   npx cf auth login
   npx cf auth whoami
   ```

4. **Publish.** The first command is a rehearsal: it checks the settings and builds, but uploads nothing.

   ```sh
   npm run deploy:check
   npm run deploy
   ```

5. **Compare with Deye Cloud.** Open **Inverter**, enter the PIN, and compare the time and the charge. Then open a private window: **Now** and **History** must open without a PIN, **Inverter** must ask for it.

A release goes through these steps and stops at the first that fails:

```mermaid
flowchart LR
    Check["Types, lint, tests"] --> Build["Build"]
    Build --> Upload["Upload the Worker<br>and its secrets"]
    Upload --> Wait["Wait until the<br>new page is served"]
    Wait --> Verify["Verify dashboard,<br>sign-in, Telegram"]
```

> [!IMPORTANT]
> `.env.vars` holds real passwords. Git ignores it; keep it that way.

## Settings

Production reads `.env.vars`, local work reads `.dev.vars`. Both follow [the same template](.dev.vars.example).

| Required | Value |
| --- | --- |
| `DEYE_APP_ID`, `DEYE_APP_SECRET` | The Deye application's credentials |
| `DEYE_EMAIL`, `DEYE_PASSWORD` | The Deye account |
| `DEYE_STATION_ID` | The numeric **Plants ID** from **Plant List → your plant → Basic Info**, not the inverter's serial number |
| `APP_PIN` | A random PIN of 6–8 digits for operators |
| `SESSION_SECRET` | At least 32 characters, for example from `openssl rand -hex 32` |
| `WORKER_URL` | The dashboard's public HTTPS address. Production only |

| Optional | Value |
| --- | --- |
| `BUILDING_NAME`, `BUILDING_ADDRESS` | Shown on the dashboard |
| `DEYE_COMPANY_ID` | For Deye organization accounts |
| `GRID_NOMINAL_V`, `GRID_NOMINAL_HZ` | For example 230 and 50. Without them the **Inverter** screen skips its voltage and frequency checks |
| `TELEGRAM_*` | See [Telegram bot](#telegram-bot) |

A deploy updates the values in the file. Secrets already in Cloudflare that the file leaves out stay as they are.

### Region and time zone

The defaults are Deye's EU servers and `Europe/Kyiv`. For another region, change `DEYE_BASE_URL` in [`cloudflare.config.ts`](cloudflare.config.ts). For another time zone, change `SITE_TIME_ZONE` there and set `VITE_SITE_TIME_ZONE` to the same zone for the build.

> [!WARNING]
> Choose the time zone before the first deploy. Stored data belongs to one station and one time zone, and the station refuses every request after either changes.

## Telegram bot

Residents ask the bot for the grid status and the battery charge. Operators get alerts.

1. Create a bot with [@BotFather](https://t.me/BotFather) and leave its Privacy Mode on.
2. Set the token and the webhook secret in `.env.vars`, then run `npm run deploy`. It registers the webhook and the bot's commands.
3. Ask each operator to start the bot and send `/id`. Add the numbers to `TELEGRAM_ALERT_USER_IDS` and deploy again.
4. For a status card in the residents' private group, add the bot to it, set `TELEGRAM_BUILDING_GROUP_ID`, deploy, run `npm run telegram:card`, and pin the card.

| Variable | Value |
| --- | --- |
| `TELEGRAM_BUILDING_BOT_TOKEN` | The token from BotFather |
| `TELEGRAM_BUILDING_WEBHOOK_SECRET` | A random secret, for example from `openssl rand -hex 32` |
| `TELEGRAM_ALERT_USER_IDS` | Who gets alerts: user IDs separated by commas |
| `TELEGRAM_BUILDING_GROUP_ID` | The group's ID, a negative number |
| `TELEGRAM_BUILDING_STATISTICS_URL` | What the bot's dashboard button opens, when it is not `WORKER_URL` |

Operators are told when:

- the charge falls below the low-charge setting;
- the inverter reports a new fault;
- collection has failed or readings have been frozen for 15 minutes, and again when that ends.

> [!TIP]
> If you put the dashboard behind Cloudflare Access, leave the bot's webhook address open.

## Keep it running

**Uptime.** Point an outside monitor at `/api/ping` every 5 minutes. It answers 200 while collection works and 503 when it does not. This is the only check that notices a station that has stopped altogether.

**Logs.** `npm run tail` streams them. Every collection writes one line with its result.

### Backups

Run `npm run backup` to export the station specified in `.env.vars`. Each completed backup is a timestamped folder under `backups/` with one NDJSON file per table. An interrupted export leaves a folder ending in `.partial`. Run the export again to get a complete copy.

To restore, replace the example timestamp with a completed folder name.

```sh
npm run backup -- restore backups/2026-12-20T12-00-00-000Z
```

The script reads the files present in the folder and sends whole rows in batches. Each request commits separately. If a later batch fails, earlier batches stay in place.

| Data | Restore behavior |
| --- | --- |
| Readings | Fills missing values and rebuilds grid spans from the earliest changed sample |
| Daily totals | Replaces fields for which the backup has a value |
| Inverter history | Adds missing records and keeps existing ones |
| Settings | Applies the operator form's limits and replaces current settings |
| Battery channels | Keeps the latest observation of each channel |

> [!CAUTION]
> Backups contain private building history. Keep them outside version control. They cover the five tables above. Outage spans older than the retained readings cannot be rebuilt from these files alone.

### Free plan

| A day | Used by collection | Free plan |
| --- | --- | --- |
| Rows read | about 130,000 | 5,000,000 |
| Rows written | about 17,000 | 100,000 |
| Requests | 1,440, plus page visits | 100,000 |

### Operator API

These requests need the session cookie from `POST /api/login`. Without `confirm=1`, `_refresh_month` and `_purge` change nothing and only report.

| Request | Does |
| --- | --- |
| `GET /api/_health` | Shows current problems, the last error and the state of every job |
| `POST /api/_backfill?from=&to=` | Refills up to 31 days of the last 90 from Deye. Dates are `YYYY-MM-DD` |
| `POST /api/_refresh_month?month=` | Compares a month (`YYYY-MM`) with Deye's totals; `confirm=1` stores Deye's |
| `POST /api/_purge?from=&to=` | Counts readings in up to 31 days, given in Unix seconds; `confirm=1` deletes them. Daily totals stay |
| `GET /api/_export?table=` | Downloads `samples`, `daily`, `device_samples`, `settings` or `channels` as NDJSON |
| `POST /api/_import?table=` | Uploads such a file, at most 16 MB at a time |
| `POST /api/_logout_all` | Signs every device out, for example after a phone is lost. A new `APP_PIN` does the same |

A backfill returns HTTP 207 if any day had a failed request. Check `detail` for errors and `stopped` for an early stop. The station keeps successful results from either source. You can retry the affected dates without overwriting existing samples.

## Local development

`npm run dev` runs the station against the [mock inverter](mock/deye.ts), with outages at 06:00–08:00 and 18:00–22:00 Kyiv time. Local data is in `.cloudflare/state`; delete that folder to start over.

```sh
# See an outage at another hour
MOCK_OUTAGES=0-3,18-22 npm run dev

# Use the real Deye, with real values in .dev.vars
DEYE_BASE_URL=https://eu1-developer.deyecloud.com/v1.0 npm run dev
```
