<div align="center" class="readme-brand">

<img src="public/icon.svg" alt="" width="96" height="96">

# Deye Backup Power Monitor

**Is the power on, and how long will the battery last?**<br>
A self-hosted dashboard for one building with a Deye inverter and a battery.

[![CI](https://github.com/BohdanBuinich/deyecloud/actions/workflows/ci.yml/badge.svg)](https://github.com/BohdanBuinich/deyecloud/actions/workflows/ci.yml)
![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers-F38020?logo=cloudflare&logoColor=white)
![Preact](https://img.shields.io/badge/Preact-11-673AB8?logo=preact&logoColor=white)
![Node.js 24.2 or newer](https://img.shields.io/badge/Node.js-%E2%89%A5%2024.2-5FA04E?logo=nodedotjs&logoColor=white)

[Get started](#get-started) · [Deployment](DEPLOY.md) · [Architecture](ARCHITECTURE.md)

</div>

## Screens

<table>
  <tr>
    <td width="50%" align="center" valign="top">
      <h3>Now</h3>
      <p>Grid status, battery charge, power flow and today's use</p>
      <img src="docs/shots/now.png" alt="Now: grid power is on and the battery is charging" width="320">
    </td>
    <td width="50%" align="center" valign="top">
      <h3>Now, during an outage</h3>
      <p>How long the battery will last, here in the dark theme</p>
      <img src="docs/shots/now-outage-dark.png" alt="Now during an outage: the battery's estimated runtime" width="320">
    </td>
  </tr>
  <tr>
    <td width="50%" align="center" valign="top">
      <h3>History</h3>
      <p>Outages and consumption by day, month and year</p>
      <img src="docs/shots/history.png" alt="History: outages and consumption by month" width="320">
    </td>
    <td width="50%" align="center" valign="top">
      <h3>Inverter</h3>
      <p>For operators, with a PIN: phases, battery, trends, log</p>
      <img src="docs/shots/inverter.png" alt="Inverter: voltages, load, battery and temperature" width="320">
    </td>
  </tr>
</table>

- Opens on any phone, installs to the home screen, and shows the last known data without a network.
- Ukrainian and English, light and dark.
- An optional [Telegram bot](DEPLOY.md#telegram-bot) answers residents and alerts operators.
- Read-only: it never sends a command to the inverter.
- One building fits the [Cloudflare Workers Free plan](DEPLOY.md#free-plan).

> [!NOTE]
> A dash on screen means there is no measurement. It does not mean zero.

## How it works

```mermaid
flowchart LR
    Inverter["Deye inverter"] --> Cloud["Deye Cloud"]
    Cloud -->|"a reading every 3 min"| Station["Station<br>Cloudflare Durable Object"]
    Station <--> DB[("SQLite")]
    Station -->|WebSocket| App["Dashboard"]
    Station -->|"replies and alerts"| Bot["Telegram bot"]
```

The station collects readings around the clock, stores them, and pushes each new one to every open dashboard. Opening a page never calls Deye. [Architecture](ARCHITECTURE.md) has the details.

## Get started

You need Node.js 24.2 or newer. A Deye account is not needed: local work runs against a mock inverter.

```sh
git clone https://github.com/BohdanBuinich/deyecloud.git
cd deyecloud
npm ci
cp .dev.vars.example .dev.vars
```

Set these three values in `.dev.vars` and leave the other placeholders in place.

```ini
DEYE_STATION_ID=1
APP_PIN=123456
SESSION_SECRET=any-local-text-of-at-least-32-characters
```

Run `npm run dev` and open <http://127.0.0.1:5174>. To connect a real inverter and publish the dashboard, follow [Deployment](DEPLOY.md).

## Commands

| Command | Does |
| --- | --- |
| `npm run dev` | Starts the app with the mock inverter |
| `npm run check` | Checks types, lint and formatting, then runs the app tests |
| `npm run format` | Formats source code, tests and configuration with Prettier |
| `npm run build` | Builds the dashboard, service worker and Worker locally |
| `npm run e2e` | Runs the browser tests in the installed Chrome |
| `npm run deploy:check` | Builds a release without publishing it |
| `npm run deploy` | Publishes a release and verifies it |
| `npm run backup` | Saves the station's history to `backups/` |
| `npm run tail` | Streams the production logs |

For the documentation site, run `npm ci --prefix site` once, then `npm test --prefix site` to build and check the guides. Open `site/_site/index.html` to preview the result.
