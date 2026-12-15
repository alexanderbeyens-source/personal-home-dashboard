# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

Northstar is a single-user personal dashboard (weather, news, daily newsletter, sports, economic indicators, optional calendar/Home Assistant/projects). React 19 + Vite frontend in `src/`, a dependency-light plain-Node (ESM, no framework) backend in `server/`. Deployed to Render Free as one web service (`render.yaml`). No database or persistent storage: all caches are in-memory.

`docs/Northstar_2.0_Functionele_Analyse.md` (Dutch) is the functional spec / PRD. Its stated precedence: the user's latest explicit decision > current code/config > the spec > historical implementation reports. Ask the user before changes that affect cost, security, infrastructure, OAuth, data loss, or external account access.

## Workflow and permissions

Details: `docs/Northstar_2.0_Functionele_Analyse.md` — §15 (cost, autonomy, permissions), §16.1 (Definition of Done), §17 (release), §22 (instructions for agents).

- **Audit → plan → implement.** Start every task with a read-only audit (code, branch/commit, config, `package.json` scripts, tests, `render.yaml`). Then present a plan: what is done, partial or missing, spec–code deviations, risks, and anything affecting cost, infrastructure or security. Implement only after the user confirms the scope. Never start the next phase on your own (§15.4).
- **Ask for explicit permission first (§15.3)** for: paid services, subscriptions or APIs; new infrastructure or hosting; a new database or migration; OAuth/authentication changes; changes to the security model or secrets; destructive changes or data loss; actions on external accounts or physical devices; changes that could substantially disrupt production.
- **No paid services or new infrastructure** without that permission. Stay on Render Free at €0 extra cost (§15.1).
- **Never commit or display secrets**: not in code, commits, logs, error messages, frontend bundles or chat output. `.env.example` holds placeholders only. Check `git status` and the diff for `.env` files or credentials before every commit (§12.6).
- **Only use scripts defined in `package.json`** (`dev`, `server`, `test`, `build`, `preview`). Don't invent scripts or tools.
- **All changes go through a branch and pull request.** Never commit or push directly to `main`: a push to `main` auto-deploys to Render. Before opening the PR, run `npm test`, `npm run build` and `git diff --check` (§16.1, §17.1). This overrides the push-to-`main` flow described in §12.1/§17.2.

## Commands

```sh
npm install
npm run server        # backend on :3001 (reads .env via process.loadEnvFile)
npm run dev           # Vite on :5173, proxies /api -> localhost:3001
npm test              # vitest run (all tests, server + frontend)
npm test -- server/news.test.js              # single file
npm test -- -t "partial test name"           # single test by name
npm run build         # tsc -b && vite build -> dist/
```

There is no linter configured; `tsc -b` (part of `build`) is the type check for `src/`. `server/` is plain JS and not type-checked.

Local dev needs a working `.env` (copy `.env.example`): `AUTH_URL`, `AUTH_SECRET` (≥32 chars), `AUTH_GITHUB_ID`, `AUTH_GITHUB_SECRET`, numeric `ALLOWED_GITHUB_ID`. Without valid auth config the server starts but every `/api/*` route returns 503 and `/healthz` reports `not_ready`. In Codespaces, Vite only allows the `$CODESPACE_NAME-5173.app.github.dev` host (`vite.config.ts`).

## Architecture

### Server (`server/index.js`)
A single `node:http` handler does everything, in this order:
1. Security headers (CSP etc.) on every response.
2. `/healthz` — unauthenticated.
3. `/api/auth/*` — delegated to `@auth/core` (GitHub provider, optional Google provider, JWT sessions). Sign-in is rejected unless the GitHub profile id equals `ALLOWED_GITHUB_ID` (role `eigenaar`) or a verified Google address is in `ALLOWED_GOOGLE_EMAILS` (role `recepten`, only when `AUTH_GOOGLE_ID`/`AUTH_GOOGLE_SECRET` are set too). The JWT keeps only `githubUserId` or `googleEmail` plus a sliding `geldigTot` (owner 8 h, second user 30 days); every request re-checks it against the env. Pure logic in `server/access.js` (`docs/recepten.md` §17).
4. Other `/api/*` — GET only, per-IP rate limit, session required, then `mayUse(rol, method, path)` from `access.js` (403 for the role `recepten` outside `/api/recepten…` and `/api/voeding/…`, and for `POST /api/recepten/ai/limiet`; the same check runs in `readProtectedWrite`, the photo route and the Smartcar redirect), then `routeApi(url)`. Returning `null` from a route means 404. Thrown errors with `status < 500` expose their message; ≥500 return a generic message and are logged via `logFetchFailure` (`server/fetch-errors.js`).
5. Everything else — static files from `dist/` with SPA fallback to `index.html` (path-traversal guarded).

`routeApi` wraps `routeApiUncached` with a per-path TTL cache + in-flight dedup (`sharedApiRouteTtl`); `?refresh=1` bypasses it. `/api/news` and `/api/newsletter` skip this layer because their services cache internally. New API routes go as `if (url.pathname === ...)` branches in `routeApiUncached`; add a TTL entry if they should be shared-cached.

Domain logic lives in separate, unit-tested modules built as factories with injected dependencies (fetchers, `now`) so tests run without network:
- `news.js` — `NEWS_SOURCES` registry (RSS/Atom/ESPN JSON), parsing, URL canonicalization, dedup, deterministic relevance score (72h decay, source type, feed position, keyword boosts), per-source isolation so one failing feed doesn't break others.
- `economics.js` — `createEconomicLoaders` (Frankfurter, ECB, World Bank, Eurostat, IMIE issuer close + delayed Xetra quote) + `createEconomicsService` with per-source last-known-good caching (`ttlMs` may be a function of time).
- `sports.js` — `createSportsService` for `/api/sport/<league>[/overview]`: ESPN standings, fixtures, news and NBA player game logs, each cached separately with last-known-good fallback.
- `newsletter.js` — reads the daily newsletter JSON (`nieuwsbrief/latest.json`, `nieuwsbrief/JJJJ-MM-DD.json`) that the owner's scheduled Claude task writes into the data repo; validates it, 5-min cache, last-good fallback. Read-only, no generation. Format: `docs/nieuwsbrief-formaat.md`.
- `recipes.js` — tab Recepten (`docs/recepten.md`): validation, add/update/delete operations and storage of `recepten/recepten.json` plus photos (`recepten/fotos/`) in the data repo, with sha-conflict retries and a git-blob fallback for files > 1 MB. Routes: `GET /api/recepten`, `POST /api/recepten/add|update|delete|gemaakt` (`gemaakt` = "made today": counted once per day in Belgian time, sets `gegeten`; a new recipe must state `gegeten`, and only an eaten recipe has a score), `POST /api/recepten/foto` (≤ 400 KB JPEG/WebP), `GET /api/recepten/foto/<id>`. Ingredient parsing, unit conversion, caption splitting and portion scaling are client-side in `src/recipes/`. Also `recepten/concepten.json` (review queue: `GET /api/recepten/concepten`, `POST /api/recepten/concepten/add|delete`; an `add` with `conceptId` removes the concept).
- `planning.js` — week planning (v2, `docs/recepten.md` §14): `recepten/weekplanning.json` (one item per planned dish on a date), `GET /api/recepten/week`, `POST /api/recepten/week/ops` (≤ 50 small, idempotent operations per request, one commit; the latest device `tijdstip` wins per item). The client (`src/recipes/usePlanning.ts` on `useSyncedOps.ts`) shows changes at once, keeps them in localStorage until saved and retries every 30 s.
- `shopping.js` — shopping list (v2, `docs/recepten.md` §15): `recepten/boodschappen.json` (lines with their per-recipe contributions; adding never counts the same recipe/day twice, the latest tap wins, `deleteMany` only removes the ids the device saw) and `recepten/instellingen.json` (shared pantry, remembered shop categories). Routes `GET /api/recepten/boodschappen|instellingen`, `POST …/ops`. Merging, unit totals and categories are client-side (`src/recipes/shopping.ts`). `public/sw.js` (registered in production only) caches the app shell and `/assets/`, never `/api/`; `src/offline.ts` lets `/recepten/boodschappen` open from the device copy before the session is confirmed, and signing out clears those device keys.
- `recipe-import.js` — recipe import from a pasted link (`POST /api/recepten/import`, `POST /api/recepten/import/foto`): schema.org JSON-LD, TikTok oEmbed, Instagram never fetched. Every fetch of a user-supplied URL must go through `safe-fetch.js`, which only connects to public addresses (DNS-time check, every redirect re-checked). Bulk import (phase 6, `src/recipes/BulkImport.tsx`): the browser reads the Instagram/TikTok data export itself (`src/recipes/bulk.ts`: TikTok favourites only), sends only the links to `POST /api/recepten/import/bulk` (≤ 10 per request) and stores concepts with `POST /api/recepten/concepten/bulk` (one commit per batch). Duplicates are matched with `sourceKey` (TikTok video number, Instagram post code) on both sides.
- `nutrition.js` — macros for Recepten: parses the NEVO CSV the owner uploads to `recepten/` or `recepten/import/` in the data repo (newest `nevo*.csv` by name; never commit NEVO data to this repo), matches ingredient names (fresh produce prefers raw NEVO foods; a sure produce match skips Open Food Facts unless `off=1`), and searches Open Food Facts shop-first (Delhaize/AH brands, then BE/NL, then unfiltered; only the query leaves the server). English ingredient names are translated client-side with a fixed word list (`src/recipes/translate.ts`, herkomst "vertaald"); with AI, Gemini returns `namenNl`. Routes `GET /api/voeding/zoek?q=`, `GET /api/voeding/voorstel?naam=…` (not shared-cached: they take query strings). The ingredient library `recepten/ingredienten.json` is stored by `recipes.js` (`GET /api/recepten/ingredienten`, `POST /api/recepten/ingredienten/set|delete`); weights and macro totals are computed client-side in `src/recipes/nutrition.ts`. Own values (`bron.type: "handmatig"`, §13) keep what was typed in `invoer` (per 100 g or per portion with its weight); the server recomputes `per100g` from it, and a macro no linked ingredient has stays null, never 0. Automatic tags (`src/recipes/tags.ts`, recomputed on display) and "Wat kan ik maken?" matching with synonyms/families (`src/recipes/pantry.ts`) are client-side too. Synonyms live in `src/recipes/synonyms.ts` and also apply to macro linking (`keyCandidates`); families only to "Wat kan ik maken?". Stored recipe macros are computed at save; when the library now links more, the detail offers "Macro's bijwerken" (never replaces own values).
- `ai.js` — optional Gemini (free tier) import for Recepten (§9 of `docs/recepten.md`): `GET /api/recepten/ai`, `POST /api/recepten/ai/import|limiet`. `GEMINI_API_KEY` stays server-side; without it the app works without AI. A hard monthly limit is stored in `recepten/ai-gebruik.json` and reserved before each call; every AI failure falls back to the manual review. AI never converts units or computes macros. The same call may return `stappenNl` (Dutch steps, accepted only with the same count and at least one real change; herkomst "vertaald", original kept). "Gezonder maken" (v2 fase 2, `docs/recepten.md` §16): `POST /api/recepten/ai/gezonder` returns the stored proposal without a call, or makes one counted call.
- `healthier.js` — prompt, answer schema and deterministic checks for "Gezonder maken": unknown ids, length limits, max 6 swaps, forbidden swaps (also checked in code), smaller portion only above the kcal threshold (both in `instellingen.json`). Proposals live in `recepten/varianten.json` (`GET /api/recepten/varianten`, `POST …/ops`: toggle/delete); no macros are stored, the client computes them (`src/recipes/healthier.ts`, `HealthierSheet.tsx`). Dropped forbidden swaps are named in `weggelatenNamen`. "Opslaan als eigen recept" sets the optional recipe field `basis` (UUID of the original) and copies its photo.
- `data.js` — ESPN sports mapping.

Outbound fetches go through `fetchJson`/`fetchText`/`readLimitedBody` in `index.js` (timeouts and response size limits) — reuse them for new sources. Failures are logged only as a fixed classification (`kind=http status=503`, `kind=timeout`, `kind=network code=ENOTFOUND`, …) with a fixed label: never log `error.message`, `error.input` or URLs, because calendar links and tokens are secrets. Tag errors you throw with `upstreamError(message, { status | kind })`. Configuration errors use `code: "invalid_config"` plus a fixed `reason`; their message is fixed text and is shown to the owner.

`server/security.test.js` spawns the real server on a random port with dummy auth env and asserts API routes are protected; keep it passing when touching request handling.

### Frontend (`src/`)
- No router library: `App.tsx` checks `/api/auth/session`, shows the sign-in screen (GitHub or Google) if unauthenticated, sends the role `recepten` to `/recepten`, then picks a page from `src/pages/` by `window.location.pathname` (`/nieuwsbrief` (alias `/briefing`), `/news`, `/recepten[/…]` (sub-routes handled inside `RecipesPage` via pushState), `/sport/<league>`, `/economie`, else `Dashboard`). Every page renders inside `AppShell` (sidebar/drawer nav + page heading); shared widgets live in `src/components/` (`newsletter`, `sports`, `economy`), and nl-BE date/number formatting in `src/format.ts`.
- Data fetching uses `useLiveResource<T>(url, refreshInterval, refreshUrl)` (`src/hooks/`), which handles polling, abort, in-flight dedup, and `loading`/`refreshing`/`error`/`updatedAt` state; render it via `Panel`/`ResourceState` (`src/components/Panel.tsx`).
- API response shapes are in `src/types.ts` and must match what `server/` returns.
- Styling is one token-based `src/styles.css` with six palettes selected by `data-theme` on `<html>`: dark `gloed` (default, orange), `gletsjer`, `orchidee`; light `zand`, `porselein`, `bloesem`. Use the tokens (`--accent`, `--warning-soft`, `--chart-secondary`, …), never hard-coded colours, and keep every palette's text ≥ 4.5:1 on `--panel` and `--raised`; no green/yellow for status; metadata ≥ 13 px. The choice is stored in localStorage (`src/theme.ts`, picker in the sidebar) and applied before first paint by `public/theme-init.js` (a same-origin file because the CSP forbids inline scripts; keep it in sync with `theme.ts`).
- Recepten UI conventions (`docs/recepten.md` §18): confirmations use `useConfirm()` (`src/components/ConfirmDialog.tsx`), never `window.confirm`; feedback and undo use `showToast` (`src/components/Toast.tsx`, mounted in `AppShell`); sync state is shown with `SyncStatus`. App.tsx retries a transient session failure (network/5xx/429) with backoff and on the `northstar:session-retry` event. Settings (pantry, healthier rules, AI) live at `/recepten/instellingen` (`src/recipes/Settings.tsx`). Font sizes are in rem and tap targets ≥ 44 px; check new screens at 260 px wide.
- `AppShell` renders a grouped sidebar (≥ 1024 px), a drawer behind a top-bar menu button below that, and a bottom tab bar on phones (< 760 px). Add new pages to `NAV_GROUPS` there; the role `recepten` gets `RECIPES_NAV_GROUPS`/`RECIPES_TAB_ITEMS` instead.
- Mercedes / Dreame integrations were evaluated and deliberately **not** implemented — don't add device adapters or credentials without the user's decision.

## Product rules (from README/spec)

- Never fabricate or use sample data (headlines, scores, events, balances, summaries, dates). Unavailable sources show an error/stale state, not placeholder values; missing values are not shown as zero; stale data is not labeled live.
- Always keep the original source article link (this is why Reuters via Google News was rejected).
- No generative-AI API dependency (§2.4). Must keep working on Render Free (sleeps after 15 min; in-memory cache is lost on wake).
- Secrets (ICS URL, HA token, OAuth secrets) stay server-side only; never sent to the browser or committed.
- Every API route except `/healthz` and the OAuth flow must stay behind the allow-listed session. The second (Google) user only gets Recepten; new routes outside `/api/recepten…` and `/api/voeding/…` are owner-only by default (`server/access.js`). Never log or send to the browser the Google address.
