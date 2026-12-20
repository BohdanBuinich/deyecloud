# Audit report: Deye backup-power monitor

Audit of branch `station-object` at `2cfb151`, deployed as Worker version `9fd00084` (build `20261220T1719-e10ab0c`). Written 2026-12-20. Phase 1 was the audit; packages A–G were then carried out on the branch (see [Status](#status)). The findings below describe production as audited.

Evidence sources:
- reading every file under `src/`, `scripts/`, `.github/` and the docs;
- `npm run check` (32 files, 250 tests, all pass, 7 s), `npm run build`, `npm audit`, `npm outdated`;
- a sourcemap breakdown of the production bundle;
- Workers Observability queries over the Durable Object era: 2026-12-19 23:36 UTC (first deploy of the station object) to 2026-12-20 17:37 UTC, about 18 h. Logs before that belong to the retired D1 Worker and are excluded;
- `cf workers deployments list` and `cf workers secrets list` (names only);
- `GET /api/status` in production and a browser session on the production dashboard during a real outage (mains off since 18:00 Kyiv time);
- small scripts run against the shared code to reproduce the DST and clock-skew findings (kept out of the repository).

No resident IPs, locations or other personal data appear in this report. The production logs do carry them (Cloudflare adds city, postal code and coordinates to every request event).

---

## Top 10

| # | Finding | Severity | Who is affected |
|---|---|---|---|
| 1 | [Nobody is told when anything breaks; alerts are not configured](#f1) | critical | operator, then residents |
| 2 | [Runtime forecast assumes the battery drains to 0 %](#f2) | important | residents |
| 3 | [Anyone can exhaust the Free plan quota with public endpoints](#f3) | important | everyone |
| 4 | [Every connect and every return to the app sends all of today, uncompressed](#f4) | important | residents on weak networks |
| 5 | [CI never ran on the deployed branch](#f5) | important | operator |
| 6 | [A wrong phone clock shows "no data" or "stale"](#f6) | important | some residents |
| 7 | [One stranger can keep the operator locked out of the PIN screen](#f7) | important | operator |
| 8 | [Each deploy re-downloads 130 KB gzip of JS for every resident](#f8) | important | residents |
| 9 | [`workers.dev` blocks the cheapest fixes (cache, WAF, rate rules)](#f9) | minor | everyone |
| 10 | [Docs and comments that no longer match the code](#f10) | minor | maintainers |

---

## Free plan budget (measured before any change)

Window: 18 h of the Durable Object era, scaled to 24 h. "Measured" means from logs; "estimate" means derived from code and payload sizes because the logs do not record it.

| Resource | Daily limit | Used per day | Share | Source |
|---|---|---|---|---|
| DO requests: alarms | | 1,440 (exactly 60 an hour, no gaps) | | measured |
| DO requests: HTTP and WebSocket upgrades | | ~1,680 (WS upgrade 672, `/api/session` 562, `/api/history` 139, rest operator) | | measured |
| DO requests: WebSocket events (resync, close) | | ~800 | | measured; whether these count on Free is undocumented |
| DO requests: cron `ensureAlarm` RPC | | 48 | | measured |
| **DO requests total** | 100,000 | **~4,000** | **4 %** | |
| Worker requests (`/api/*`; static files do not invoke the Worker) | 100,000 | ~1,700 + browser reports | 2 % | measured |
| Rows read: collection | | 103 avg × 1,440 = 148k | | measured (`tick` logs: p50 103, p99 112) |
| Rows read: battery job (every 6 h) | | 4 × 26–35k = 105–140k, growing to ~4 × 90k at 60 days of samples | | measured 26,585 and 35,187 |
| Rows read: snapshots for pages (`/api/live`, `/api/status`, resync) | | ~700 × ~750 = ~0.5M | | estimate: today has 473 samples at 19:37 Kyiv time |
| **Rows read total** | 5,000,000 | **~0.75–1.0M** | **15–20 %** | |
| Rows written: collection | | 8.9 avg × 1,440 = 12.8k | | measured |
| Rows written: `setAlarm` (billed as a row each) | | 1,440 | | Cloudflare pricing page |
| **Rows written total** | 100,000 | **~14k** | **14 %** | |
| Duration | 13,000 GB-s | 1,440 × 0.21 s × 0.125 GB = ~38 GB-s | 0.3 % | measured wall time; idle hibernatable time is not billed |
| CPU per alarm | 10 ms (Workers Free) | avg 7.3 ms, p99 15 ms, max 48–66 ms | over on p99 | measured, version `7a18345c`; no request failed |
| CPU per DO fetch | 10 ms | avg 2.7 ms, p99 10–12 ms, max 20 ms | | measured |
| Storage | 5 GB | 737 KB | 0 % | `tick.bytes` |

Notes:
- The brief's "6 ms CPU, 0.1 s wall" is close: after the timer fix (version `7a18345c`) alarms average 7.3 ms CPU and 211 ms wall (p99 991 ms). Before it (`6efd5199`) they averaged 14.4 s wall.
- Alarm CPU p99 is above the 10 ms Workers Free figure. Cloudflare does not publish a separate Free CPU limit for Durable Objects and every alarm finished `ok`, so this is headroom to watch, not a failure.
- Normal use leaves large headroom. The risk is abuse ([F3](#f3)), not growth.

---

## 6.1 Reliability and correctness of data

<a id="f1"></a>
### F1. Nobody is told when anything breaks; alerts are not configured — critical

**Evidence**
- `cf workers secrets list` in production has no `TELEGRAM_ALERT_USER_IDS`. `tick.ts:75` returns before queueing when the list is empty. So no low-battery or inverter-fault alert has ever been sent from this deployment.
- There is no alert of any kind for: Deye login on hold, collection failing (`health.last_error`), readings frozen, alarm missing, or a job stuck in error. `GET /api/_health` exists but requires the operator cookie, so no uptime checker can poll it. The cron watchdog (`index.ts:24`) only re-arms a missing alarm; it does not notice an alarm that runs but stores nothing.
- `console.warn("Collection failed", …)` is the only trace, and nobody reads the logs.

**Impact.** The operator learns about a broken Deye login or a dead logger from residents, hours later. Residents see "Дані застаріли" with no hint of when it will be fixed.

**Proposed fix.** (a) Set `TELEGRAM_ALERT_USER_IDS` (needs the user's IDs; a config change, not code). (b) Add operator alerts to the same outbox: "collection failing for 15 min", "Deye login on hold", "readings frozen for 30 min", "back to normal". (c) Optional: a public, token-guarded `/api/_health?key=…` or a minimal unauthenticated `/api/ping` with no data, for a free external uptime monitor.

<a id="f2"></a>
### F2. Runtime forecast assumes the battery drains to 0 % — important

**Evidence**
- `domain/now.ts:43` passes `floorSoc: st.battery.floorSoc ?? 0`.
- Production `/api/status` right now: `battery.floorSoc: null`, `capKwh: 62.18`, `soc: 90`, `avgBattW: 3640`. The dashboard shows "Вистачить до ≈ 11:00, ще приблизно 15 год 22 хв" (checked in the browser).
- `floorSoc` comes from `/config/battery` (the `batteryConfig` job) or a floor learned over 5 days with 100+ readings. Neither is available in production, so the fallback is 0 %.
- If the inverter really shuts down at 10 % the honest figure is 13 h 40 min; at 20 %, 11 h 57 min. The forecast also shows no range, although load during an evening outage changes by ±50 % within minutes (samples 3,640 → 5,660 W between 19:03 and 19:10).

**Impact.** The one number residents plan around (fridges, lifts, water pumps) can be 2–3 h too optimistic.

**Proposed fix.** Make the shutdown level an operator setting (with the Deye value when available, then the learned value), and show no forecast, or a clearly conservative one, while it is unknown. Show a range from the 15-min average and a higher recent load ("≈ 10–12 год"). Log in `_health` why `floorSoc` is missing.

### F11. Deye is polled every minute but publishes about every 3 minutes — minor

**Evidence.** Today's 473 samples between 00:00 and 19:37 Kyiv time are 2.5 min apart on average (`/api/status`), for 1,180 alarms. Each alarm makes at least two Deye calls (`station/latest`, `device/latest`), about 2,900 calls a day, two thirds returning a reading we already have.

**Impact.** No budget problem. It raises the chance of Deye rate limits and account flags, and a 429 or 5xx is treated as a token failure (`client.ts:51`, `failed()` counts any HTTP ≥ 400), which triggers a re-login when the token is older than 10 minutes.

**Proposed fix.** Keep the minute alarm but skip `device/latest` until the last reading is ~2.5 min old, or schedule the next alarm from the reading's own timestamp. Treat 429/5xx as "Deye unavailable", not as an auth failure.

### F12. Two different staleness thresholds — minor

`STALE_AFTER_S` is 12 min on the server (`constants.ts:4`), `STALE_AFTER_MIN` 15 min in the UI (`shared/config.ts:3`, whose comment still says Deye reports every 5 min). Between 12 and 15 min the server stops storing samples while the page still says "live". **Fix:** one constant in `shared/`.

### F13. A 25-hour day draws one 2-hour slot — minor

Reproduced: `hourStarts("2026-10-25")` returns 24 slots for a 25 h day, slot #2 lasting 2 h, so the day chart and "Таблиця по годинах" merge the repeated 03:00 hour. Outage minutes and totals are correct (spans and `dayBounds` are DST-safe and tested). **Fix:** build hour starts by adding 3,600 s from midnight, not from wall-clock hours.

### F14. Outage detection and totals — no defect found

- At the current outage the last sample with mains is 17:57 (226 V), the first without is 18:00 (0 V, battery 210 W → 3,640 W). The span boundary is 18:00, the right answer at Deye's 3-minute cadence.
- `replayGrid` anchoring, the 10-minute hold, gaps as unknown time, imports and purge rebuilding from the earliest sample are all covered by tests, including midnight and DST cases (`grid.test.ts`, `history.test.ts`, `jobs.test.ts`).
- Month close and settle logic compare with Deye's month list with a 0.05 kWh tolerance and close on day 8. Today's totals match the Deye values the station stored; a comparison of past months against Deye was not repeated because it needs an operator session.

### F15. Concurrency is not "serialised by input gates" — minor

`ARCHITECTURE.md` says input gates serialise requests and the alarm, so no locks are needed. Input gates only hold while storage is awaited; during `await fetch()` to Deye other events run. `POST /api/_poll` or `/_backfill` can therefore overlap an alarm and call Deye twice. Writes are idempotent upserts inside synchronous transactions and the Deye login is de-duplicated (`client.ts:108`), so no corruption was found. **Fix:** correct the docs; optionally queue manual polls into the next alarm.

### F16. Battery analysis job reads 35k rows and has no test — minor

`jobs/battery.ts` reads every sample of 60 days and runs `json_each` over 30 days of inverter history every 6 h (measured 26,585 and 35,187 rows). It will reach ~90k rows per run. Its pure model (`shared/battery.ts`) is tested; the SQL is not. **Fix:** run daily, read a 5-minute aggregate, add a test.

---

## 6.2 Loading, delivery and resilience

<a id="f4"></a>
### F4. Every connect and every return to the app sends all of today, uncompressed — important

**Evidence**
- `/api/status` at 19:37 is 44,381 bytes of JSON (5,167 bytes gzip over HTTP). Each of the 473 samples is an object with six repeated keys (~93 bytes).
- Over the WebSocket the same snapshot goes uncompressed. It is sent on every connect, and `link.ts:131` sends `resync` every time a page becomes visible while its socket is still open. Phones switch visibility constantly.
- 672 WebSocket upgrades and ~800 WebSocket events a day today; each snapshot also costs ~750 rows read ([budget](#free-plan-budget-measured-before-any-change)).

**Impact.** On a congested mobile network during an outage, 45 KB uncompressed (and growing through the day) arrives late or not at all, and the 5 s snapshot deadline (`link.ts:57`) turns it into an HTTP fallback.

**Proposed fix.** Resync with the newest timestamp the page holds and answer with a tick from there; send today's samples in a compact columnar form (one array per field, ~4× smaller); keep the last snapshot string in memory in the object, rebuilt once per collection, so a connect costs no rows.

### F17. Browser reports: healthy so far, too little data to judge — measured

13 page loads reported between 17:21 and 17:35 UTC: all got first data over the socket in 111–681 ms (median ~190 ms), none fell back to polling, no skew, no socket failure. One report carries only `Script error.` at `:0`, a cross-origin error with no detail (an extension or an in-app browser). **Fix:** drop `Script error.` without a stack, add `navigator.userAgent` family and connection type (no identifiers) so failures can be grouped.

### F18. Old clients still call removed endpoints — minor, fading

`GET /api/building/status` (the D1-era endpoint) reached the station 56 times since 23:36 (53 answered 401 before the 404 change, 3 answered 404 after it). These are pages still controlled by an old service worker. They update on the browser's next service-worker check. Nothing to do beyond watching that the count reaches zero.

<a id="f8"></a>
### F8. Each deploy re-downloads 130 KB gzip of JS for every resident — important

**Evidence.** Bundle 420.7 KB (130.3 KB gzip), attributed by sourcemap:

| Part | KB (minified) |
|---|---|
| react-dom | 201.2 |
| app features (all screens, including operator-only Inverter) | 38.0 |
| both message catalogs (uk and en) | 27.5 |
| react-intl stack: ICU parser 19.9, @formatjs/intl 10.4, skeleton parser 6.6, intl-messageformat 5.6, react-intl 2.7, memoize 1.1 | 46.3 |
| UI, charts, domain, station link, shared | ~70 |
| react + scheduler | 11.3 |

16 deploys happened in the last 24 h; every one changes the bundle hash, so each resident downloads the whole bundle again on the next launch, often during an outage. Fonts (two variable families, ~86 KB precached) do not change between deploys.

**Proposed fix, options.**
- Preact with `preact/compat`: about −185 KB minified; React 19 APIs used here (`useSyncExternalStore`, hooks) are supported. Risk: small compatibility differences, tested by the component tests in [F23](#f23).
- Replace react-intl with precompiled messages and a tiny formatter using `Intl.PluralRules` and `Intl.NumberFormat`: about −40 KB, and one catalog per language loaded on demand: about −13 KB.
- Lazy-load the Inverter tab: about −25 KB for residents.
- Split vendor code into its own chunk so a deploy that only changes app code keeps the vendor file cached.

### F19. Service worker — behaves as designed; two edge cases — minor

- Navigation is network-first with a 3 s cap and the precached shell as fallback; precache 22 files, 551.7 KiB. On a slow link a launch gets the previous shell, and the skew guard (`update.ts`) allows one reload per server build per tab, so a tab can stay on the old build until the next launch. The old shell matches its own precached JS, so it works.
- `skipWaiting()` plus `clientsClaim()` plus `cleanupOutdatedCaches()` swap the cache under an open page; harmless today because there are no lazy chunks, but it breaks as soon as code splitting ([F8](#f8)) is added. Precache cleanup must then wait for the next navigation.
- Not verified on a real iOS standalone PWA in this audit (no device). Planned: a Playwright WebKit run plus a manual check on an iPhone.

### F20. Deploys drop every socket — expected, cost is small

Each deploy restarts the object; open pages reconnect after 1 s (`link.ts:228`) and receive a full snapshot each ([F4](#f4)). Previous versions answered for about a minute after a deploy (brief). With `/api/session` and the snapshot, a deploy costs ~2 DO requests and ~750 rows per open page. Measured user-visible effect: not available yet (the reports went live after the last deploy). **Fix:** measure on the next deploy with the `ws` and `first` reports; F4 makes it cheap.

---

## 6.3 Security

<a id="f3"></a>
### F3. Anyone can exhaust the Free plan quota with public endpoints — important

**Evidence**
- `/api/status`, `/api/history`, `/api/live` and `POST /api/telegram/building` all reach the Durable Object with no rate limit (`routes.ts:38`, `index.ts:22`); every answer is `Cache-Control: no-store`.
- Cost per call: a snapshot reads ~750 rows today (up to ~1,000 late in the day); `/api/history?range=day&date=…` reads a whole day for any date.
- Arithmetic: ~1 request a second to `/api/status` is 86k DO requests a day; ~6,700 snapshots exhaust 5M rows read. A single open socket can send `resync` in a loop, each answered with a full snapshot (`Station.ts:83`) at no request cost if WebSocket messages are not counted.
- When a Free limit is exceeded, "further operations on your Durable Objects may fail" until 00:00 UTC: the dashboard, the bot and the alarm stop together.
- The WebSocket upgrade has no `Origin` check, so any other site can open sockets from its visitors' browsers.
- The Telegram webhook secret is checked inside the object, so a flood with a wrong secret still costs DO requests.

**Impact.** A bored script kiddie, or one broken client in a loop, can take the building's dashboard offline for the rest of the day, typically during an outage when attention is highest.

**Proposed fix.**
1. Cache the snapshot string in the object's memory, rebuilt once per collection (0 rows per connect).
2. Throttle `resync` per socket (at most once per 10 s) and cap open sockets (for example 500).
3. A Workers Rate Limiting binding in the Worker in front of the object (per client key, a 10 s or 60 s window). Its availability on the Free plan is not stated in the docs; verify, otherwise a small in-memory limiter in the object.
4. Check `Origin` on `/api/live`; check the Telegram secret in the Worker.
5. Edge caching of past days' history needs a custom domain ([F9](#f9)).

<a id="f7"></a>
### F7. One stranger can keep the operator locked out of the PIN screen — important

**Evidence.** The PIN guard is a single global row (`session.ts:50`). After 11 failures every new failure holds all logins for 15 min, and `pin_fails` never decays; it resets only on a successful login. One wrong attempt every 15 minutes from anywhere keeps the real operator out indefinitely. The deploy script's own login check (`deploy.mjs:84`) would also start failing.

Brute force itself is not a risk: 10⁶–10⁸ PINs at one try per 15 min.

**Proposed fix.** Per-client buckets keyed by a salted hash of the client IP (never stored raw), plus a global ceiling, and decay of the counter after a quiet hour.

### F21. Sessions, cookies, CSRF — no defect found

Cookie `HttpOnly; Secure; SameSite=Lax`, one year, HMAC key derived from `SESSION_SECRET` and the PIN, revocation by epoch, timing-safe comparisons. Cross-site POSTs carry no cookie under `SameSite=Lax`, and `workers.dev` is on the Public Suffix List, so other `*.workers.dev` sites are cross-site. Operator GETs (`/api/_export`) are top-level-navigable but only download to the operator. OK.

### F22. Smaller security items — minor

- **CSP** is only `frame-ancestors`. The page has one inline script (theme), so a strict policy needs its hash: `default-src 'self'; script-src 'self' 'sha256-…'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' wss://<host>; worker-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'`.
- **`/api/_client`** validates names and lengths and JSON-encodes everything, so there is no log injection. There is no rate limit; a flood would consume Worker requests and the Workers Logs daily event allowance. Sample or rate-limit per client and drop events once a page has sent 100.
- **Dev uses production credentials.** `.dev.vars` defines the same Deye account and the same Telegram bot token as production. A local `npm run dev` logs in to Deye separately; if Deye invalidates older tokens on login (not verified), production then hits an auth failure. Use a separate bot for dev and, if Deye allows, a separate developer app.
- **`npm audit`:** 4 moderate advisories in `glob`/`minimatch` under `workbox-build`, build-time only, nothing shipped. Majors available: hono 5, TypeScript 7, vitest 5.
- **CI supply chain** is good: actions pinned by SHA, read-only token, `persist-credentials: false`, Pages build with `--ignore-scripts`.
- **Public repository** tracks `.inbox/deyecloud/codex/*.md` (old agent review notes), although `.gitignore` lists `.inbox/`. No serials or personal data found in them; they are stale and should be deleted.

---

## 6.4 Code quality and architecture

<a id="f10"></a>
### F10. Docs and comments that no longer match the code — minor

- `ARCHITECTURE.md` "input gates serialise … no locks" ([F15](#f15-concurrency-is-not-serialised-by-input-gates--minor)).
- `DEPLOY.md` Free plan paragraph: CPU is 7 ms on average, and the battery job adds 26–35k rows four times a day; `setAlarm` rows are not counted.
- `shared/config.ts` and `shared/battery.ts` comments speak of 5-minute samples and a cron that no longer exists.
- `health.energy` column is never written (`schema.ts:34`).

### F24. Duplicated wire contract — minor

`Status`, `BuildingPower`, `Day`, `DayTotals` and `LiveMessage` are declared in `worker/station/live.ts`, `worker/station/grid.ts` and `worker/station/history.ts`, and again in `client/api/endpoints.ts`. They already differ: the client allows `power: null`. Nothing validates what arrives, so an old cached snapshot of another shape (`cache.ts` checks only `v: 1`) is rendered as is. **Fix:** one contract module in `src/shared/`, imported by both sides; validate at the two client entry points (socket message, saved snapshot) with a small hand-written guard or valibot (~1–2 KB used); bump the cache version on any change.

### F25. Hono routes — minor

Consistent and short. Gaps: query parsing is ad hoc per route; `GET /api/device/history` accepts any `sn`; `POST /api/_import` reads an unbounded body (operator only). `onError` hides details from residents. Fine to keep Hono (small, maintained).

### F26. React — mostly sound

- State: one `StationLink` behind `useSyncExternalStore`, screens use `useLoad`. Clear. `useLoad` re-implements visibility and focus refresh that `StationLink` already does; the operator screens could share one refresh source.
- `/api/session` runs on every page load (562 DO requests a day) only to decide the Inverter tab badge. A non-HttpOnly `deye_role=operator` hint cookie set at login, or asking only when the Inverter tab opens, removes it.
- Accessibility is above average: live regions, a hidden text equivalent of the power flow, `prefers-reduced-motion`, a table alternative to the day chart, labelled PIN input. Not checked: contrast ratios of the orange "battery" tone on dark backgrounds, focus order in the settings sheet.
- Copy: Ukrainian and English catalogs have the same 340 keys; 8 keys look unused but are built dynamically (`common.<tab>`, `theme.<mode>`). Ukrainian copy reads naturally; "Вистачить до ≈ 11:00" is the place where wording must carry uncertainty ([F2](#f2)).

### F27. Dead code and stale artifacts — minor

- `design/`: 30 PNG frames and reference images plus six puppeteer scripts that nothing references; `puppeteer-core` is a devDependency only for them. The untracked `design/backup-power-v3.html` is the user's and stays.
- `dist/` locally is stale (ignored by Git).
- About 25 exports are used only in their own file or only by tests (for example `tabFromPath`, `buildStatus`, `escapeMarkdown`, `offsetMinutes`).

### F28. Logging — gaps

Cannot be answered from logs today: rows read per HTTP request or snapshot, how many sockets are open, why a collection produced no sample (frozen vs Deye error vs no change), Deye latency per call. **Fix:** one structured line per request handled by the object (`{req:{path,status,rowsRead,ms}}`) sampled for public paths; add `sockets` and `reason` to the `tick` line.

---

## 6.5 Testing and tooling

<a id="f5"></a>
### F5. CI never ran on the deployed branch — important

`ci.yml` runs on pushes to `main` and `room/**` and PRs to `main`. `station-object` is 28 commits ahead of `main` and deployed to production; none of them ran in CI. Locally everything passes. **Fix:** run CI on every push.

<a id="f23"></a>
### F23. Coverage gaps — important for future rewrites

- No tests for the `Station` class (alarm re-arm, WebSocket accept, resync, auto-response), `analyseBattery`, any React component, or the service worker.
- 250 unit tests are fast (2.7 s) and test real logic on real SQLite; no test asserts only on mocks.
- Recommendation: `@cloudflare/vitest-pool-workers` for 5–8 tests of the object (alarm, socket, rate limits); Vitest with happy-dom for the Now screen states (live, stale, empty, offline, low battery); Playwright for three flows (offline launch from the service worker, outage display, PIN login). Skip a preview deploy in CI: a Free account has no separate preview Durable Object worth testing against.

### F29. Developer experience — minor

Local setup is documented and works. `.dev.vars.example` lacks `GRID_NOMINAL_V`, `GRID_NOMINAL_HZ`, `TELEGRAM_BUILDING_GROUP_ID`, `TELEGRAM_BUILDING_STATISTICS_URL` and `DEYE_RELAY_URL`, which production uses or supports. `vite build` warns that `inlineDynamicImports` is deprecated.

---

## 6.6 Operations and cost

<a id="f9"></a>
### F9. `workers.dev` blocks the cheapest fixes — minor

The Cache API works only on custom domains, WAF and rate-limiting rules need a zone, and some networks throttle `*.workers.dev`. A custom domain (about USD 10 a year for a domain; Cloudflare's Free zone plan costs nothing) would allow edge-caching past history and the shell, a WAF rate rule in front of `/api/*`, and a stable address if the account changes. Recommendation only; nothing bought.

### F30. Backups — minor

`GET /api/_export` streams tables as NDJSON and was used 23 times since the move; there is no scheduled backup. Durable Object storage has 30-day point-in-time recovery from Cloudflare, but `grid_spans` and `daily` are kept forever and exist only there. **Fix:** a weekly scheduled export by the operator's machine or a GitHub Action with a token, stored privately (not in this public repository).

### F31. Deploy safety — minor

`deploy.mjs` checks `/api/status`, the PIN login and the webhook, but not that the answering build is the new one (`X-App-Build`), and old code answered for ~1 min after a deploy. Rollback is `cf workers deployments` to a previous version, not documented. 16 deploys in 24 h made F8 worse. **Fix:** wait until `X-App-Build` matches, then verify; document rollback in `DEPLOY.md`.

---

## 6.7 Product and UX (findings only)

- **Now screen during the outage** (checked in production): clear headline "Світла немає з 18:00 · уже 1 год 40 хв", charge 90 %, power flow, today chart. The forecast is the weak spot ([F2](#f2)).
- **Telegram:** the private menu and group card are clear. There is no outage message at all: residents get no "світло зникло / повернулося" in the group. Opportunity: post grid lost and restored to the group (with a cooldown so a flickering grid does not spam).
- **Stale versus server unreachable** are distinguished ("Дані застаріли" vs "Немає зв'язку із сервером"); good.
- Opportunities, not built: web push for residents (iOS needs the installed PWA, iOS 16.4+), a home-screen widget, outage history export for the building's chat.

<a id="f6"></a>
### F6. A wrong phone clock shows "no data" or "stale" — important

**Evidence.** Reproduced with the shared code for a reading 90 s old: phone clock on time or 10 min fast → `current`; 3 min slow → `unavailable` (the empty "Чекаємо дані" hero); 16 min fast → `stale`. Freshness is judged against `Date.now()` (`ui/hooks.ts:5`, `shared/freeze.ts:14`).

**Impact.** Residents with a phone clock a few minutes slow, common on phones with automatic time off, see no data during an outage although the server is fine.

**Proposed fix.** Every snapshot and tick carries the server time; the link keeps `offset = serverNow − Date.now()` and the UI uses corrected time. Covered by a failing test first.

---

## Execution plan (approved 2026-12-20)

The user approved packages A–G and declined H (custom domain) for now. Decisions: no Telegram alert recipients yet; the forecast counts down to a 10 % cutoff, read from Deye when the account may read it; work stays on `station-object`; CI is out of scope. Touched areas are rewritten, not patched, and the old tests are replaced by a new suite.

Deye answers `/config/battery` with `2101042 auth no operation permission` for this account (seen in the logs), and no measure point carries the cutoff. So the cutoff comes from Deye when permitted, else from a new operator setting, else 10 %.

**Toolchain.** TypeScript 7, Vitest 5, Hono 5, oxlint with type-aware rules (typescript-eslint does not support TypeScript 7). Preact 11 with signals replaces React 19, and `intl-messageformat` with messages precompiled at build time replaces react-intl, for the weak-network bundle (F8). valibot validates the wire contract at the client boundary.

**Target layout.**

| Area | Shape |
|---|---|
| `src/shared/contract/` | One wire contract: valibot schemas for status, the columnar day, live messages and API answers; types are inferred from them. Shared constants (staleness, cutoff default) live next to it. |
| `src/worker/index.ts` | Routes only: assets, browser reports, the Telegram webhook (secret checked here, before the object), `/api/ping`, then the station. |
| `src/worker/station/Station.ts` | The object shell: alarm, fetch, sockets. Keeps the current snapshot in memory, rebuilt once per collection. |
| `src/worker/station/live/` | Socket hub: `Origin` check, socket cap, resync throttle, delta sync from the client's last sample. |
| `src/worker/station/monitor/` | Collection health → operator alerts (queued, a no-op without recipients) and `/api/ping`. |
| `src/worker/station/http/` | Hono routes, session and a per-client PIN guard (hashed address, decaying). |
| `src/client/state/` | Station state as signals: link, cache, server clock offset. |
| `src/client/features/*` | Screens; the Inverter screen loads on demand. |

**Live protocol v2.** The socket URL carries the client's day and last sample (`/api/live?date=…&after=…`), so a reconnect sends only what the page lacks. Messages carry `serverTime`. The day travels as columns, not as an array of objects.

**Tests.** Three Vitest projects: `unit` (Node: pure domain and SQL modules on `node:sqlite`), `worker` (the station object in workerd via `@cloudflare/vitest-plugin`: alarms, sockets, routes, against a mock Deye), `ui` (happy-dom with Testing Library). Playwright runs the app end to end against the same mock Deye, which also serves `npm run dev` without production credentials.

**Order.** Toolchain → D (small bugs, test first) → shared contract → C (live protocol and state) → A (monitoring) → B (forecast) → E (bundle) → G (operations, cleanup, docs). F runs through all of them: each rewritten area gets its new tests and its old tests are deleted.

---

## Status

Packages A–G are done on `station-object`; H (custom domain, [F9](#f9)) is declined for now. **Deployed** on 2026-12-20 as Worker version `d80b39c3`, build `20261220T2054-cdd9363`, after a backup of production storage; the previous version `9fd00084` is the rollback target. `npm run check` passes (343 tests in three Vitest projects) and `npm run e2e` passes (6 browser tests in Chrome against the mock Deye).

| Finding | Status | Where |
|---|---|---|
| F1 Nobody is told when anything breaks | **fixed** in code: collection, login-hold and frozen problems alert after 15 min and on recovery; public `/api/ping` for an outside monitor; `/api/_health` for the operator. A health card on the Inverter screen was built and then removed at the user's request. No recipients yet, by the user's choice, so alerts stay off until IDs are added | `station/monitor/` |
| F2 Forecast assumes 0 % | **fixed**: counts down to the cutoff (Deye → operator setting → 10 %), shows a range from the hour's high draw to the 15-min average, hours instead of an ambiguous clock time past 18 h; the operator can set the cutoff in Settings | `shared/forecast.ts`, `settings.ts` |
| F3 Quota exhaustion through public endpoints | **fixed** in code: a page gets only what it lacks; resync throttled to one full answer per 10 s; 30 messages a minute per socket; 300 sockets; `Origin` checked; browser reports rate-limited per address | `live/hub.ts`, `live/view.ts`, `clientReport.ts` |
| F4 All of today on every connect | **fixed**: connect and `/api/status` carry the page's day and newest sample; the day travels as columns | `shared/contract/` |
| F5 CI never ran on the deployed branch | out of scope (user) | |
| F6 Wrong phone clock | **fixed**: every answer carries the server's time; the page judges age on it | `client/state/clock.ts` |
| F7 One stranger can lock out the operator | **fixed**: wrong PINs counted per hashed client, decaying; a global brake only for floods | `http/pinGuard.ts` |
| F8 130 KB gzip per deploy | **fixed**: Preact 11 with signals, messages precompiled without the ICU parser, the Inverter screen on demand, a `vendor` chunk. First load 135.8 → 50.3 KB gzip | `vite.config.ts`, `tools/messages.ts`, `ui/lazy.tsx` |
| F9 `workers.dev` | declined for now | |
| F10 Docs out of date | **fixed**: `README.md`, `ARCHITECTURE.md` and `DEPLOY.md` match the code; stale cadence and cron comments corrected | |
| F11 Polling cadence | **fixed** the real risk: a 429 or 5xx is "Deye unavailable", not a bad token, so it no longer forces a login. **Kept** minute polling after measuring today's production samples: 73 % arrive 3 min apart but 25 % sooner, so skipping minutes would delay a quarter of readings, and Deye calls cost no Free-plan budget | `deye/client.ts`, `constants.ts` |
| F12 Two staleness thresholds | **fixed**: one 12-minute rule | `shared/freshness.ts` |
| F13 25-hour day | **fixed**: hour slots follow real hours | `shared/siteTime.ts` |
| F14 Outage detection and totals | no defect; covered by the moved tests | `grid.test.ts`, `history.test.ts` |
| F15 Input gates | **fixed** in the docs; overlapping work was already safe (idempotent upserts, shared login, poll-now once a minute) | `ARCHITECTURE.md` |
| F16 Battery analysis | **fixed**: worse than estimated. Measured in the Workers runtime at 60 days of samples and 30 days of inverter history, one run read **254,087 rows**, four times a day (~1M, a fifth of the daily budget). The mid-charge voltage is now kept as reports arrive, the samples are read once and thinned in code, and the job runs daily: **29,093 rows** a run, guarded by a test | `jobs/battery.ts`, `device.ts` |
| F17 Browser reports | measured; reports now also carry nothing past a per-address limit | |
| F18 Old clients | fading; removed endpoints answer 404 | |
| F19 Cache swap under an open page | **handled**: pages reload when a new worker activates; a lazy chunk that fails to load offers a reload | `ui/lazy.tsx` |
| F20 Deploys drop every socket | expected; pages reconnect asking only for what they lack | |
| F21 Sessions, cookies, CSRF | no defect | |
| F22 Smaller security items | **fixed**: full Content-Security-Policy written at build time with the theme script's hash (checked in Chrome on a built app: no violations); browser reports limited to 30 a minute per address; `.inbox/` deleted; `npm run dev` talks to a mock Deye. `npm audit`: the same 4 moderate build-time advisories under `workbox-build`, whose forced fix downgrades the PWA plugin | `tools/csp.ts`, `clientReport.ts`, `mock/` |
| F23 Coverage gaps | **fixed**: the station object, sockets, routes and budgets in the Workers runtime; components in happy-dom; the public screens in Chrome (Playwright) | `vitest.config.ts`, `e2e/` |
| F24 Duplicated wire contract | **fixed**: one contract with valibot schemas | `shared/contract/` |
| F25 Hono routes | **fixed**: Hono 5 with per-route guards; device history only by a real serial; imports at most 16 MB | `http/app.ts` |
| F26 `/api/session` on every load | **fixed**: the role is remembered on the device; a 401 signs the page out | `client/state/session.ts` |
| F27 Dead code and artifacts | **fixed**: design captures and scripts removed (the user's `design/backup-power-v3.html` untouched); 33 exports made private, 3 dead functions deleted (knip) | |
| F28 Logging | **fixed** for collections: one line with outcome, rows, open sockets and wall time. Per-request lines are still not logged | `Station.ts` |
| F29 Developer experience | **fixed**: `.dev.vars.example` lists every supported variable; local dev needs no Deye account. The `inlineDynamicImports` warning comes from inside the latest `vite-plugin-pwa` | |
| F30 Backups | **fixed** by hand: `npm run backup` and `restore`, tried against the local station. Nothing runs on a schedule | `scripts/backup.mjs` |
| F31 Deploy safety | **fixed**: the deploy waits until production answers with its own build before verifying; rollback documented; migrations only add, so the previous build runs on upgraded storage | `scripts/deploy.mjs`, `DEPLOY.md` |

Found while executing:
- The first migrations dropped columns the production build reads (`auth.pin_fails`, `auth.pin_next`, `health.energy`, `alert_state.battery_at`). A rollback after deploying would have broken the operator's sign-in and collection. They now only add; drop those columns in a later release.
- A 429 or 5xx from Deye made the station log in again; fixed with F11.

## Free plan budget, before and after

"Before" is production as audited. "After" is measured in the Workers runtime by the tests on a station holding 20 hours of minute samples (pages) or 60 days (battery), and becomes a production measurement after the deploy.

| Resource | Daily limit | Before | After | How |
|---|---|---|---|---|
| DO requests | 100,000 | ~4,000 (4 %) | ~3,400 (3 %): `/api/session` on every load (562) is gone | estimate from the before counts |
| Rows read: collection | | 103 × 1,440 = 148k | 104 in production (101–111, mains on): ~150k. The test station's 79 / 123 was optimistic | production `tick` logs |
| Rows read: battery job | | 4 × 26–35k now, 4 × 254k at 60 days | 1 × 29k | measured |
| Rows read: pages | | ~700 × ~750 = ~0.5M | ~700 × 9 for pages that hold today, ~1,200 for a first visit: well under 0.1M | measured per connect |
| **Rows read total** | 5,000,000 | **0.75–1.0M, heading to ~1.6M (15–32 %)** | **~0.27M (5 %)** | |
| Rows written | 100,000 | ~14k (14 %) | ~16k (16 %): 9.8 a collection in production plus `setAlarm` | production `tick` logs |
| App JS on first load (gzip) | | 135.8 KB | 50.3 KB | build |
| JS re-downloaded per deploy of app code (gzip) | | 135.8 KB | 35.7 KB | build |
| Precache | | 22 entries, 569 KiB | 23 entries, 348 KiB | build |

Rows written went up by about 2,000 a day: each collection now rebuilds the snapshot pages connect to, which is what makes connects cost 9 rows instead of a whole day. Checked after the deploy: the dashboard, operator sign-in and Telegram webhook (deploy script); `X-App-Build` on `/api/ping`; eight collections in the logs (`stored` and `same`, 82–428 ms, no exceptions); and a Chrome session on production (mains state and forecast shown, the full CSP served with no violations, the service worker active, reconnects asking only for what the page lacks, no HTTP polling, no console errors). CPU per alarm is not in the tail output; read it from the Workers Observability dashboard.

After later deploys: check the `tick` log lines (`outcome`, `rowsRead`, `rowsWritten`, `ms`), `X-App-Build` on `/api/ping`, a real browser session, and the Cloudflare dashboard's daily usage against this table.
