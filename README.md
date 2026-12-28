# Northstar · Personal Home Dashboard

A responsive personal dashboard for live weather, headlines, sports scores, daily reference exchange rates, and optional calendar/Home Assistant connections. The user interface is in Dutch (`nl-BE` date formatting; numbers still use a decimal point); news articles are shown in their original language.

## Run locally

1. Install Node.js 20.19+ and run `npm install`.
2. Copy `.env.example` to `.env`.
3. Create a GitHub OAuth App for local development. Set its callback URL to `http://localhost:5173/api/auth/callback/github`, then set `AUTH_GITHUB_ID`, `AUTH_GITHUB_SECRET`, your numeric `ALLOWED_GITHUB_ID`, and `AUTH_SECRET` in `.env`. Generate the secret with `openssl rand -base64 32`.
4. In one terminal run `npm run server`.
5. In another terminal run `npm run dev`, then open the address printed by Vite (usually `http://localhost:5173`).

The development server forwards `/api` requests to the local Node server. For local OAuth, set `AUTH_URL=http://localhost:5173`. The server refuses protected API access until the authentication settings are valid.

## Use from GitHub Codespaces

For development, start the backend and frontend in separate terminals:

```sh
npm run server
npm run dev
```

In the Codespaces **Ports** tab, forward port **5173** and keep its visibility **Private**. Open the forwarded 5173 URL on your iPhone or iPad while signed in to GitHub. The Vite proxy sends `/api` requests to the backend inside the Codespace, so you do not need to forward port 3001 for development. Vite allows only the current Codespace's `-5173.app.github.dev` hostname.

## Deploy to Render

The root `render.yaml` defines one Free Node Web Service connected to this repository's `main` branch. In Render, create a **Blueprint** from the GitHub repository and review the service before creating it. Render supplies `PORT`; the server binds to `0.0.0.0`. The health check uses `/healthz`. The Node.js version is pinned to the 24.x line via `engines` in `package.json`, which Render reads at build time; use Node 24 locally as well.

The Blueprint uses:

```sh
npm ci && npm run build
npm run server
```

Before the first deploy:

1. Create a GitHub OAuth App with callback URL `https://YOUR-SERVICE.onrender.com/api/auth/callback/github`.
2. In Render's service environment settings, set `AUTH_URL` to `https://YOUR-SERVICE.onrender.com`, and supply `AUTH_GITHUB_ID`, `AUTH_GITHUB_SECRET`, and your numeric `ALLOWED_GITHUB_ID`. Render generates `AUTH_SECRET` from the Blueprint.
3. Optionally set `WEATHER_LAT`, `WEATHER_LON`, and `WEATHER_LOCATION`; `CALENDAR_ICS_URL`, `HOME_ASSISTANT_URL`, `HOME_ASSISTANT_TOKEN`, `PROJECTS_JSON` and the `SMARTCAR_*` variables are only needed for those integrations. Keep secrets and private URLs in Render's environment settings, never in the repository.

The app uses no database or persistent filesystem storage. Render Free services sleep after 15 minutes without traffic and take about a minute to wake. Home Assistant must be reachable from Render; a LAN-only instance will not work, and should not be exposed directly just to connect it.

The default weather location is Diest. Override `WEATHER_LAT`, `WEATHER_LON`, and `WEATHER_LOCATION` in the server environment to use another location.

Do not make the service public without authentication. All API routes require the allow-listed GitHub account; only `/healthz` and the OAuth flow are unauthenticated. A Smart TV browser must support GitHub sign-in to use the service.

## Pages

`/` overview (newsletter summary, weather, agenda, sport and economy summaries) · `/nieuwsbrief` daily newsletter (alias `/briefing`) · `/agenda` the next 14 days from all calendars · `/news` news centre · `/sport/<league>` full standings, fixtures, news and player lines · `/economie` full economic cockpit · `/weer` detailed forecast · `/taken` task list · `/gezondheid` health data. The server falls back to `index.html` for these paths.

## Live data and integrations

- Weather: one Open-Meteo forecast call (current, 7 days hourly and daily, local time zone) for the coordinates in `.env`. The dashboard shows the current conditions, morning (06–12), afternoon (12–18) and evening (18–24) averages for today and the next three days; `/weer` adds a 48-hour temperature and rain-probability chart, a seven-day table, UV and sunrise/sunset. Missing hourly values are shown as unavailable, never as zero.
- Headlines: the protected `/api/news` route aggregates VRT NWS, BBC News, The Guardian, Ars Technica, BBC Technology, MIT Technology Review, BBC Business, De Tijd, Simon Willison, GitHub Changelog, ESPN NBA News, BBC Sport's Premier League feed, and selected Sporza Belgian-football stories. VRT NWS (Dutch headlines feed) is the Belgian general-news source; RTBF Belgique is not an active source. The dashboard news list shows up to five balanced headlines. `/news` provides category, source, publication-date, and relevance/recency sorting. Relevance is a deterministic ranking using a 72-hour time decay, source type, feed position, and a small set of explicit high-impact headline terms; it does not display a numeric score. Feeds are fetched server-side, cached in memory, and isolated so one unavailable source does not block the rest. Legacy `world`, `technology`, and `business` category requests remain supported.
- Reuters: an official public Reuters RSS feed could not be confirmed. A live Google News RSS candidate returned recent Reuters-attributed headlines, dates, and a Reuters publisher label, but its article links resolve only to Google News and its source metadata links to the Reuters homepage. It is not enabled because an original Reuters article URL cannot be reliably retained.
- Sports: `/api/sport/<nba|pro-league|premier-league>` (full detail) and `/api/sport/<league>/overview` (dashboard) combine ESPN's public standings, scoreboards (soccer per month, NBA in a seven-day window) and competition news with the existing Sporza and BBC feeds, plus the latest ESPN game log lines of Toumani Camara (POR) and AJ Mitchell (OKC). The dashboard widget shows the last three results, the next three fixtures and the top five per competition; on the NBA tab only the Lakers, Trail Blazers and Thunder games are listed. These ESPN endpoints are public but undocumented. The older routes used by the briefing remain: ESPN's public NBA and Premier League scoreboards; NBA news is also from ESPN. Sporza's Dutch Atom feed is filtered by its explicit `Jupiler Pro League` and `Rode Duivels` tags, keeping its general sports coverage out of Belgian football. The Premier League standings link opens the league's live table.
- Daily newsletter: replaces the former generated daily briefing. The owner's scheduled Claude task writes each edition as JSON to `nieuwsbrief/latest.json` and `nieuwsbrief/JJJJ-MM-DD.json` in the data repository (`GITHUB_DATA_REPO`); `/api/newsletter` reads it read-only with `GITHUB_DATA_TOKEN`, validates it, caches it for 5 minutes and falls back to the last good copy. The dashboard says clearly when today's edition has not appeared yet. Format and rules: `docs/nieuwsbrief-formaat.md`.
- Economic cockpit: Frankfurter's daily EUR reference rates; ECB policy rates and Belgian new-housing-loan rates; World Bank annual global real GDP growth; Eurostat Belgian and euro-area HICP; Eurostat Belgian household electricity and natural-gas prices; and an IMIE quote: the delayed Xetra price from Deutsche Börse (same fund, ISIN IE00B3YLTY66, ticker SPYI) with the SPDR issuer's official daily closing price as fallback. Official rates/inflation/mortgage/energy/GDP series include compact history and frequency labels. Energy is a household consumer price for stated consumption bands, including taxes and levies, not a wholesale quote. Mortgage data is a historical average, not a bank offer. Source-specific caches retain the last successful observation on temporary failures.
- IMIE chart (`/api/economy/imie-history?range=1d|5d|1m|3m|6m|ytd|1y|3y|5y|10y`): 1D uses today's delayed Xetra trades (5-minute points; change versus the previous session's last trade). 5D–10J use the issuer's official daily NAV history (State Street SPDR xlsx, in USD, read with a small built-in zip/xlsx reader) converted to EUR with the ECB reference rate of the same or previous business day (Frankfurter), adjusted for share splits (1:25 on 2026-02-23) and reduced to at most 260 points. NAV in EUR can differ slightly from the Xetra price. Both sources are cached (NAV and FX 6 h; intraday 60 s while Xetra trades) with last-known-good fallback, and each range is labelled with its basis and source.
- Market-data limitation: a clearly documented, free, reliable broad-market index API was not available, so no standalone market index is shown. IMIE uses Deutsche Börse's public but undocumented quote endpoint (no key; about 15 minutes delayed; cached 60 s during Xetra trading hours and 30 min otherwise) and is always labelled as delayed, never as live. If that endpoint changes or fails, the issuer's closing price is shown instead. It is a global-equity ETF quote, not an index level. No portfolio holdings, balances, or personal returns are inferred.
- Calendars: set `CALENDAR_ICS_URLS` to a JSON list of `{ "name", "url", "color"? }` (up to 12; `webcal://` links are accepted), or the older single `CALENDAR_ICS_URL`. Each feed is fetched server-side (https only, max 5 MB, own 5-minute cache with last-known-good fallback), recurring events (`RRULE`, `EXDATE`, moved or cancelled occurrences) are expanded with `ical.js` for the next 14 days, and a failing calendar is reported by name without hiding the others. The URLs never reach the browser or error messages. If the value of `CALENDAR_ICS_URLS` is invalid, the agenda shows why (curly quotes, quotes around the whole value, missing `[ ]`, missing `url` field, an invalid link for calendar N, …) and the log shows `kind=config reason=…`; neither contains the configured links. A correct value looks like `[{"name":"Gezin","url":"webcal://…"}]` with straight quotes.
  - iCloud: in the Calendar app (or icloud.com/calendar) open a calendar's sharing settings, enable **Public Calendar** and copy the link; repeat per calendar. Anyone who has such a link can read that calendar, so treat it as a secret and only store it in Render's environment. Turning **Public Calendar** off again invalidates the link.
- Smart home: set `HOME_ASSISTANT_URL` and `HOME_ASSISTANT_TOKEN`. The token remains on the server.
- Projects: set `PROJECTS_JSON`, for example `[{\"name\":\"Portfolio\",\"url\":\"https://example.com\",\"description\":\"Personal site\"}]`.

The calendar and Home Assistant cards show a connection state until configured. No fake/sample headlines, scores, events, or balances are used. Providers can rate-limit or change their public endpoints, so unavailable live sources are shown as errors rather than replaced with sample values.

## Task list

The tab Taken (`/taken`) is a personal task list inspired by Todoist: subtasks, labels, due dates with times, repeating tasks, and quick add in plain Dutch ("Bel mama morgen 18u @telefoon"). It has the views Vandaag, Binnenkort, Kalender, Labels and Afgewerkt, a widget on the overview page and a block in the newsletter. Full spec: `docs/taken.md`.

The tab Fitness (`/fitness`) is a workout log for the gym, made for the phone: start a session, pick a machine or exercise, log weight and reps per set (prefilled from the previous set), with an automatic rest timer, personal records, history and a progress chart per exercise. Data is stored as `fitness/fitness.json` in the data repository, like the tasks. Full spec: `docs/fitness.md`.

- Storage: `taken/taken.json` in the same private data repository as the reading list (`GITHUB_DATA_TOKEN`, `GITHUB_DATA_REPO`; optional `GITHUB_DATA_TASKS_PATH`). The file is created on the first change; every batch of changes is one commit.
- Sync: changes show at once, wait on the device until saved, and reach other open devices within seconds through `GET /api/taken/stream` (server-sent events).
- Security: `POST /api/taken/ops` goes through the same checks as every other write route (allow-listed session, `Origin` equal to `AUTH_URL`, CSRF token, body limit, rate limit). The stream and `GET /api/taken` need the owner's session.

## Health data (Garmin via intervals.icu)

Garmin's official Health API is only available to businesses (for your own account there is now the Personal API, see below), and Apple Health has no web API, so Northstar reads Garmin data through [intervals.icu](https://intervals.icu/) (free), which syncs with Garmin Connect.

- Data: per day sleep duration, sleep score, resting heart rate, HRV and steps for the last 14 days (`/api/v1/athlete/{id}/wellness`), plus the latest activities of the last 30 days (`/activities`). Field names follow intervals.icu's OpenAPI spec. Values that are missing or zero are shown as "niet beschikbaar", never as 0. Cached 30 minutes with last-known-good fallback; if one of the two calls fails, the other still shows.
- Setup: create an intervals.icu account, connect Garmin in its settings with wellness sync enabled, create an API key under *Settings → Developer settings*, and set `INTERVALS_ATHLETE_ID` (e.g. `i12345`) and `INTERVALS_API_KEY` in Render. The key is sent only to intervals.icu (HTTP basic auth, username `API_KEY`) and never reaches the browser. If only some wellness fields arrive, reconnecting Garmin in intervals.icu usually helps.
- Apple Health was evaluated and not implemented: it would need a paid forwarding app on the iPhone plus persistent storage, which Northstar does not have.

## Garmin Connect Personal API

Garmin's official, free [Personal API](https://developer.garmin.com/gc-developer-program/personal/personal-api) gives read access to your own account. The Garmin widget on the overview shows sleep with the recommended bedtime, Body Battery, steps, stress, resting heart rate, intensity minutes and the latest five activities with totals per strength exercise (`GET /api/garmin`), plus HRV, VO2max, fitness age and weight (`GET /api/garmin/extra`); owner only, next to the intervals.icu widget. `server/garmin.js` holds the client and `server/garmin-service.js` the cache.

- The key goes only to Garmin's token endpoint. The 24-hour token is reused, also after Render Free wakes up: it is kept in `garmin/token.json` in the private data repository, encrypted (AES-256-GCM) with a key derived from `GARMIN_API_KEY`.
- Garmin allows only a few token requests a day and publishes no number; users report 5, failed ones included. Northstar asks at most 3 in 24 hours and waits 6 hours after a failure, counted in `garmin/aanvragen.json`. Every run of `scripts/garmin-test.js` costs one too.
- Known problem: since December 2026 Garmin's token endpoint often answers 500 to cloud servers, including Render, while the same key works elsewhere ([CIQQA-4964](https://forums.garmin.com/developer/connect-iq/i/bug-reports/personal-api-token-endpoint-returns-500-for-valid-keys-from-aws-eu-west-1-since-2026-12-04)). The widget then says that it gets no access token; the Render logs show `Garmin failed: token` with the status.
- One update is three data calls, cached 30 minutes. The refresh button asks Garmin at most every 5 minutes. A failure is not retried before a waiting time: 5 minutes, or for a rate limit at least 15 minutes or as long as Garmin asks.
- HRV, VO2max, fitness age and weight need calls of their own. They are fetched together (four calls) at most 4 times a day and at least an hour apart, whatever the refresh button does. A failed round counts too, but without an access token no round starts. The times of these rounds, and until when Garmin asked to wait, are kept in `garmin/aanvragen.json` in the private data repository, because Render Free forgets them when it sleeps; no health data goes there. Without a data repository the count only lives in memory.
- The last HRV, VO2max, fitness age and weight are also kept in the browser of the device that received them, until you sign out. A second device shows them after its own allowed round, or while the server still has them.
- Missing values are shown as missing, never as 0. When an update fails, the last good data stays visible and is marked as out of date.

### Token through your iPhone

Garmin often refuses token requests from Render, but a token requested elsewhere does work there according to other users. With `GARMIN_TOKEN_SECRET` set, the server requests no token itself; a Shortcut on your iPhone does, over your own connection. Reading data still only happens on the server, after signing in.

1. Create a secret of at least 32 characters, e.g. `openssl rand -hex 32`, and add it in Render as `GARMIN_TOKEN_SECRET`, next to `GARMIN_API_KEY`.
2. In the Shortcuts app, create a shortcut named *Garmin-token* with these actions:
   - *Get Contents of URL* `https://<your Northstar address>/healthz` (wakes Render).
   - *Get Contents of URL* `https://personal.connectapi.garmin.com/personalapitoken-service/personal-api/personal-api-key/token`, method POST, header `Authorization` = `ApiKey <your Garmin key>`, header `Accept` = `*/*`.
   - *Get Contents of URL* `https://<your Northstar address>/api/garmin/token`, method POST, header `Authorization` = `Bearer <your secret>`, request body JSON with text field `token` = the result of the previous action.
   - *Show Notification* with the result.
3. Run it once by hand, then add two *Time of Day* automations a day that run immediately. A token lasts 24 hours and is replaced in its last hour, so the second one is a safety net.

The shortcut contains your Garmin key and the secret: never share it. The secret can only hand over a token, not read data.

A test script shows in detail what your account returns, including strength sets.

1. **Create the key:** sign in to Garmin Connect on the web, open [Personal API Key](https://connect.garmin.com/app/settings/personalApiToken), choose *Create Key* and an expiry (30, 90, 180 days or one year). It is shown only once.
2. **Codespaces:** GitHub → *Settings* → *Codespaces* → *Secrets* → *New secret*, name `GARMIN_API_KEY`, with access to this repository. Stop and start the Codespace afterwards.
3. **Render:** service `northstar-dashboard` → *Environment* → add `GARMIN_API_KEY`, then save and deploy.

```sh
npm ci
npm install --no-save @garmin/fitsdk        # Garmin's free FIT reader, only for the separate strength sets
node scripts/garmin-test.js                 # shows your data in the terminal
node scripts/garmin-test.js --zonder-waarden  # only what is available, safe to share
node scripts/garmin-test.js --activiteit <id> # a specific strength activity
```

The output is health data: this repository is public, so never commit it or paste it in an issue or pull request. The script writes no files.

## Duolingo (unofficial public profile)

Duolingo has no official public API. Northstar reads the streak and XP from the unofficial, undocumented endpoint behind duolingo.com profile pages (`https://www.duolingo.com/2017-06-30/users?username=…`). It needs no login, token or password, only the username of a **public** profile.

- Data: current streak and its start date, whether today's lesson is done (the streak's last day is today), still to do (yesterday) or the streak is broken, total XP, the current course and up to five courses by XP. All other profile fields are dropped on the server. Missing values are shown as "niet beschikbaar", never as 0. Cached 15 minutes with last-known-good fallback (then labelled stale).
- Setup: make sure the Duolingo profile is public and set `DUOLINGO_USERNAME` in Render. Only the username is sent to duolingo.com; nothing reaches the browser except the mapped values and a link to the profile.
- Caveat: because the endpoint is unofficial it can change, be rate limited or blocked without notice. Northstar then shows an error or stale state; remove `DUOLINGO_USERNAME` to hide the data.

## Vehicle (Mercedes-Benz via Smartcar, read-only)

The dashboard card **Auto** shows the battery percentage, range, whether the car is charging or the cable is connected, when the car last reported these values and when Northstar last fetched them. It uses [Smartcar](https://smartcar.com), an official partner of Mercedes-Benz Connectivity Services, on the Smartcar Free plan (1 vehicle, $0). Only signals are read; no commands (charging, locks, location) are requested or sent.

- API: Smartcar Vehicles API **v3** (v2.0 is deprecated on 1 December 2026). The server requests an application token with the client credentials (valid 1 hour, no refresh token) and finds the connected vehicle via `GET /v3/connections`. The connection itself is stored by Smartcar, so nothing has to be stored by Northstar and a Render restart or sleep does not lose the link. The client secret and tokens stay on the server and are never logged or sent to the browser.
- Data: `tractionbattery-stateofcharge`, `tractionbattery-range`, `charge-ischarging` and `charge-ischargingcableconnected`, read with one list call (single-signal calls only if battery or range are missing). Missing values are shown as "niet beschikbaar", never as 0.
- Fetching: only when the dashboard is opened, with a 60-minute in-memory cache; the refresh button fetches again at most once per 5 minutes. No background polling and no webhooks. On a failure (car asleep or unreachable, rate limit, plan limit) the last valid value is shown as stale with its time; without an earlier value the card shows that the data is temporarily unavailable, and Northstar waits at least 5 minutes (or Smartcar's `retry-after`) before trying again. After a Render restart the last valid value is gone until the next successful fetch.
- States: "niet gekoppeld" (with a **Auto koppelen** button), "opnieuw autoriseren nodig" (connection `DISABLED`, a Smartcar re-authentication error, or no usable signal while Smartcar asks to re-authenticate; a `DEGRADED` connection is still read, and the reason is logged as a `Smartcar diagnostic: reauth_required …` line with fixed codes only), "geen gegevens van Mercedes" (`access_denied`: the connection already has `read_battery` and `read_charge`, yet every signal is refused with a re-authentication error, so a new Connect flow would not help; logged as `Smartcar diagnostic: access_denied …`) and "data tijdelijk niet beschikbaar". The card stays hidden until the three variables are set.
- Connect flow: `/api/smartcar/connect` redirects to Smartcar Connect (`response_type=none`, `mode=live`, `scope=read_battery read_charge`, no code exchange; the scope overrides the dashboard's Vehicle Access selection) with a signed, single-use `state` (15 minutes). `/api/smartcar/callback` checks that state and redirects back to the dashboard. Both, and `/api/vehicle`, require the allow-listed GitHub session.

Setup (once):

1. In the Smartcar dashboard, under **Vehicle Access**, select only state of charge, range, charging status and charging cable connected. Do not select location or any command.
2. Under **API Credentials**, create a client secret (shown once) and copy the client ID and secret directly into Render.
3. Add the redirect URI `https://YOUR-SERVICE.onrender.com/api/smartcar/callback` (the same address as `AUTH_URL`).
4. In Render, set `SMARTCAR_CLIENT_ID`, `SMARTCAR_CLIENT_SECRET`, `SMARTCAR_REDIRECT_URI` (the URI from step 3) and `SMARTCAR_APPLICATION_ID` (under **Configuration → Application details**; not a secret). The server rejects a redirect URI that does not point to `/api/smartcar/callback` on `AUTH_URL`.
5. Open the dashboard, tap **Auto koppelen**, sign in with the Mercedes me account and approve. Mercedes me connect services must be active.

The Connect URL needs the Application ID, which differs from the client ID for client IDs of the form `client_…`. `SMARTCAR_APPLICATION_ID` is optional only for older apps where both are the same value; without it the client ID is used. The card stays hidden until the client ID, secret and redirect URI are set.

## Mobility & Home · Phase 3 assessment (revised 25 November 2026)

This section records the integration-availability assessment. The Mercedes-Benz route has since been implemented as the read-only **Auto** card (see above and functional analysis section 13.7, decision of 25 November 2026). The Dreame robot remains outside the user interface: the former `/mobility` page stays removed and no Dreame data is contacted or simulated. This revision supersedes the assessment of 23 November 2026, which was outdated on two points: an official partner route now exists for Mercedes-Benz EVs in Europe, and the Dreame L50s Pro Ultra is Matter-certified.

| Area | Mercedes-Benz CLA 250+ (2026, Europe) | Dreame L50s Pro Ultra |
| --- | --- | --- |
| Feasibility status | **Implemented** (read-only, Smartcar Vehicles API v3) after the owner confirmed VIN compatibility and that state of charge and range are in the Free plan | Feasible only with a local controller at home; no supported €0 cloud-only route |
| Candidate route | Smartcar, official partner of Mercedes-Benz Connectivity Services (announced September 2025, available in Europe since 15 December 2025). Supports BEV and PHEV for new connections in, among others, Belgium and the Netherlands. | Matter (certified: CSA252E1MAT45619-24, 21 May 2025, Matter 1.4, family variant SKU "L50s Pro Ultra R2508"). Matter is local-network only, so Northstar on Render needs a home controller with its own API (Home Assistant, Homey Pro or SmartThings). |
| Data exposed | Charge (cable connected, charging status, timers, limit, time to complete, wattage), traction battery (state of charge, range, nominal capacity), precise location, odometer. Free plan has "limited vehicle signals"; exact coverage must be verified in the Smartcar dashboard. | Via Matter: operational state, run mode, clean mode, service area (rooms). Battery level, consumables and cleaning history are not confirmed via Matter; these are only available through the community cloud integration. |
| Authentication and user actions | Smartcar developer account (free); OAuth consent with Mercedes me account; VIN entry required by Mercedes during connection. Mercedes me connect services must be active; whether a paid subscription is required was not documented. | Matter pairing code from the Dreamehome app (Device settings → Smart Home Integration → Matter), paired with a Matter controller. Controller exposes data via its own API/token. |
| Cost | Smartcar Free: $0, 1 real vehicle, no credit card. Smartcar Build: from $1.99 per vehicle per application per month (only if Free-plan signals are insufficient). | Home Assistant Green €179 one-off, remote access via free Cloudflare Tunnel or Home Assistant Cloud from $6.50/month; Homey Pro mini €279 one-off; SmartThings €0 if a compatible Samsung TV/hub is already present. |
| Render Free fit and limitations | Fetch on dashboard open with a 60-minute in-memory cache; no webhooks (missed while the service sleeps). The refresh-token storage issue is resolved by v3: application tokens (client credentials, 1 hour) are requested again after a restart and the connection is stored by Smartcar. | Northstar would read from the home controller over HTTPS. SmartThings tokens expire after ~24 hours and need refresh-token persistence, same storage issue. |
| Rejected alternatives | Mercedes developer portal direct: connected-vehicle API pricing is "contact sales"; BYOCAR is a test option, not a permanent personal-use plan. High Mobility: monthly per-vehicle fee and B2B application review. mbapi2020 (Home Assistant community): supports CLA 2025+, but has had login-flow changes (passkeys), an SSL error since 23 July 2026, and a maintainer handover. | Direct Dreame cloud from Node: undocumented protocol, password stored on Render, breaks on cloud changes. Valetudo: model not found on the supported-robots list; rooting voids warranty. Apple Home: no public API. |
| Decision | Implemented on 25 November 2026 with the owner's approval (option A: v3 application tokens, Free plan only, no extra storage or service). | Not implemented. Reassess only if the owner approves a one-off hardware purchase (Home Assistant Green recommended, as it can also host Mercedes integration) and revises the out-of-scope rule for Home Assistant. |

Research references, checked 25 November 2026:

- [Smartcar × Mercedes-Benz Connectivity Services partnership](https://smartcar.com/blog/smartcar-partners-with-mercedes-benz-connectivity-services-gmbh)
- [Smartcar Mercedes integration details (regions, powertrains, signals, VIN step)](https://smartcar.com/docs/help/oem-integrations/mercedes/whats-new)
- [Smartcar pricing](https://smartcar.com/pricing)
- [Mercedes-Benz connected-vehicle API pricing ("contact sales") and BYOCAR](https://data.mercedes-benz.com/products/vehicle-status)
- [High Mobility Mercedes-Benz requirements](https://docs.high-mobility.com/guides/platform/daimler)
- [mbapi2020 community status](https://community.home-assistant.io/t/mercedes-me-component/41911)
- [Dreame Matter certification (L50s Pro Ultra R2508)](https://www.matteralpha.com/dreame/dreame-robot-vacuum-and-mop-p2974)
- [Home Assistant Green pricing](https://www.nabucasa.com/news/2026-01-08-green-pricing-change/)
- [Homey Pro mini](https://homey.app/en-nl/homey-pro-mini/)
- [SmartThings token lifetime](https://developer.smartthings.com/docs/getting-started/authorization-and-permissions)
- [Smartcar v3 application token (client credentials, 1 hour, no refresh token)](https://smartcar.com/docs/api-reference/authorization/request-access-token)
- [Smartcar Connect (`response_type=none`) and its response](https://smartcar.com/docs/connect/redirect-to-connect)
- [Smartcar connections, signals and rate limits](https://smartcar.com/docs/api-reference/list-connections), [signals](https://smartcar.com/docs/api-reference/list-signals), [API limits](https://smartcar.com/docs/help/api-limits)

Keep `.env` private and never commit real calendar URLs, Home Assistant tokens, or other credentials.

Run the focused automated regression suite with `npm test`.
