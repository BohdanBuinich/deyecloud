<div align="center" class="readme-brand">

<img src="public/icon.svg" alt="" width="96" height="96">

# Deye Backup Power Monitor

[![CI](https://github.com/botnick/deyecloud/actions/workflows/ci.yml/badge.svg)](https://github.com/botnick/deyecloud/actions/workflows/ci.yml)
![Cloudflare Workers + Durable Objects](https://img.shields.io/badge/Cloudflare-Durable%20Objects-F38020?logo=cloudflare&logoColor=white)
![Preact 11](https://img.shields.io/badge/Preact-11-673AB8?logo=preact&logoColor=white)
![Dashboard languages: Ukrainian and English](https://img.shields.io/badge/Language-Ukrainian%20%2F%20English-0057B7)

[Deployment](DEPLOY.md) · [Architecture](ARCHITECTURE.md) · [Screenshots](#screenshots)

</div>

A self-hosted dashboard for one building's backup power. Residents can check whether mains is available, see the battery charge and estimated runtime, and review recorded outages. Operators sign in to view the inverter, its phases, and its event log.

| Screen | What it shows |
| --- | --- |
| **Зараз** (Now) | Mains status, battery charge, power flow, and today's measurements. |
| **Історія** (History) | Recorded outages and consumption by day, month, or year. |
| **Інвертор** (Inverter) | Operator-only diagnostics, per-phase readings, trends, and settings. |

The dashboard opens in Ukrainian by default. Choose **Українська** or **English** in the same menu as Light, Dark, and System themes. Language does not change the station calendar (`Europe/Kyiv` by default). Residents never need a PIN. A dash means no measurement; it is not zero.

## Run it

Use Node.js 24.2 or newer and a Deye Cloud developer application with Station Monitoring and Device Monitoring access. Follow the [local setup](DEPLOY.md#run-locally) before [deploying](DEPLOY.md#deploy-to-cloudflare).

```mermaid
flowchart LR
    Deye["Deye Cloud"] -->|Each new reading| Station["Station object<br/>(SQLite)"]
    Station -->|Live over WebSocket| Dashboard["Dashboard"]
    Station -->|Status and alerts| Telegram["Optional Telegram bot"]
```

One Cloudflare Durable Object per station reads Deye Cloud as new readings arrive, stores the readings in its own SQLite database, and pushes each new reading to open dashboards over a WebSocket. Opening a screen never contacts Deye. The station never sends inverter control commands. GitHub Pages hosts the documentation only.

## Screenshots

| Now | Backup power, dark theme | History |
| --- | --- | --- |
| [![Now screen and power flow](docs/shots/now.png)](docs/shots/now.png) | [![Battery runtime during an outage](docs/shots/now-outage-dark.png)](docs/shots/now-outage-dark.png) | [![Monthly outage and consumption history](docs/shots/history.png)](docs/shots/history.png) |

| Inverter | Operator sign-in |
| --- | --- |
| [![Inverter diagnostics preview](docs/shots/inverter.png)](docs/shots/inverter.png) | [![Operator PIN screen](docs/shots/pin.png)](docs/shots/pin.png) |
