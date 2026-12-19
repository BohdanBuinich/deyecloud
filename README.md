<div align="center" class="readme-brand">

<img src="public/icon.svg" alt="" width="96" height="96">

# Deye Solar Monitor

[![Continuous integration](https://github.com/botnick/deyecloud/actions/workflows/ci.yml/badge.svg)](https://github.com/botnick/deyecloud/actions/workflows/ci.yml)
![Cloudflare Workers + D1](https://img.shields.io/badge/Cloudflare-Workers%20%2B%20D1-F38020?logo=cloudflare&logoColor=white)
![React 19](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)
![Installable PWA](https://img.shields.io/badge/PWA-installable-5A0FC8?logo=pwa&logoColor=white)
![Dashboard language: Ukrainian](https://img.shields.io/badge/Language-Ukrainian-0057B7)

<p><a href="DEPLOY.md">Deployment</a> · <a href="ARCHITECTURE.md">Architecture</a> · <a href="#legacy-screenshots">Screenshots</a></p>

</div>

A self-hosted dashboard for a building with a Deye Cloud station. Residents can check battery charge and browse energy history without an account or PIN. Operators get a separate sign-in for settings, diagnostics, and manual polling.

The dashboard is available in **Ukrainian only**. The documentation is in English, and the dashboard uses `Europe/Kyiv` by default.

## What you can see

| Access | What's available |
| --- | --- |
| **Visitors** | The latest recorded battery charge and observation time, plus read-only energy history and totals. Anyone with the dashboard URL can see this data. |
| **Operators** | Settings, diagnostics, and manual polling. Sign in with the operator PIN; don't share it with visitors. |

An optional Telegram bot adds two buttons to a pinned message in a private group. **Check charge** shows an alert only to the person who pressed it; **Open statistics** links to the same public dashboard.

## Run your own dashboard

You'll need Node.js 22 or newer, Deye Cloud developer credentials, and the numeric ID of the station you want to monitor. Local development runs the Worker and D1 on your machine, but polls the real Deye Cloud API. You don't need a Cloudflare account to try it locally.

- [Run locally](DEPLOY.md#run-locally) to configure the station and verify visitor and operator access.
- [Deploy to Cloudflare](DEPLOY.md#deploy-to-cloudflare) to collect readings on a schedule and share the dashboard.
- [Set up the optional Telegram bot](DEPLOY.md#optional-telegram-bot) for a private group.

## How it works

A Cloudflare Worker polls the Deye Cloud API and stores readings and rollups in D1. The React dashboard reads through the Worker; Deye credentials never go to the browser. GitHub Pages hosts only this documentation, not the dashboard or its data.

```mermaid
flowchart TD
    accTitle: Deye Solar Monitor overview
    accDescr: The Cloudflare Worker receives telemetry from Deye Cloud, stores it in D1, and serves the dashboard and optional Telegram integration.
    Deye["Deye Cloud"] -->|Telemetry| Worker["Cloudflare Worker"]
    Worker <-->|Read and store| DB[("D1 database")]
    Worker --> Dashboard["Ukrainian dashboard"]
    Worker --> Telegram["Telegram bot (optional)"]
```

See [Architecture](ARCHITECTURE.md) for the data flow, storage, and access boundaries.

## Legacy screenshots

These archived captures show the previous Thai-language dashboard. They do not reflect the current Ukrainian-only interface or its access rules.

![Legacy dashboard overview showing the home, daily energy, weather, and history views](docs/shots/banner.png)

*Legacy overview: four views from the previous dashboard.*

| Home | Daily energy | History |
| --- | --- | --- |
| [![Legacy home screen with the energy flow diagram](docs/shots/home.png)](docs/shots/home.png) | [![Legacy daily energy screen with charts](docs/shots/today.png)](docs/shots/today.png) | [![Legacy energy history screen](docs/shots/history.png)](docs/shots/history.png) |

<details>
<summary>More legacy screenshots</summary>

- **Dashboard and energy flow:** [weather](docs/shots/weather.png), [daylight](docs/shots/hero-day.png), [evening](docs/shots/hero-golden.png), and [night](docs/shots/hero-night.png).
- **Battery and usage:** [battery status](docs/shots/card-battery-now.png), [battery health](docs/shots/card-battery.png), [day and night usage](docs/shots/card-daynight.png), [self-consumption](docs/shots/selfuse.png), and [savings](docs/shots/saved.png).
- **History and forecast:** [monthly summary](docs/shots/month.png), [annual summary](docs/shots/card-year.png), [production forecast](docs/shots/forecast.png), and [forecast accuracy](docs/shots/accuracy.png).

</details>
