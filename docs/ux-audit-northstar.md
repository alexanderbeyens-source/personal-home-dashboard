# UX/UI audit Northstar (all pages)

**Date:** 16 December 2026 · **Tested on:** `main` 49d3f90 · **Code changed:** no. This report only contains findings and proposals.

This is Phase 2 of the UX/UI revision. Phase 1, the inventory of pages, widgets and flows, was confirmed beforehand. The earlier report on Recepten (`docs/ux-rapport.md`) was used only as a cross-check: Recepten was audited again in full.

---

## 1. Summary

**What already works well (keep it):**
- No horizontal scrolling on any of the 24 screens at the normal widths 375–1920 px.
- Colour contrast is good in 5 of the 6 themes. Focus outlines are visible, there's a "Naar inhoud" skip link, and "reduce motion" is respected.
- Every widget has a loading skeleton, and the server-waking and offline screens explain themselves clearly.
- Touch targets are mostly ≥ 44 px. The exceptions are small inline source links.
- The empty states in Recepten are friendly and come with an action button.

**The 5 biggest problems (P1):**
1. **iPhone zooms in** when you tap the "Taak toevoegen" form or the news filters, because those fields use text smaller than 16 px.
2. **Sport doesn't fit on an iPhone.** The standings table is cut off on the right, and with larger text the whole page scrolls sideways.
3. **Larger text and narrow screens break the layout.** Tab labels split mid-word ("Nieuwsbrie‑f", "Boodschap‑pen"). This fails WCAG 1.4.4 and 1.4.10.
4. **Error states contradict themselves.** If your agenda fails to load, the widget also says "Geen afspraken in de komende twee weken", which looks like a free schedule. The same happens with tasks.
5. **Content jumps while it loads.** Widgets grow when their data arrives and push down what you were about to tap. The Overview scores 0.59 on iPhone; Google rates anything above 0.25 as "poor".

There are also 4 **taste choices** (section 4) that I need you to decide before I build them.

---

## 2. How I tested (and the limits)

- **App setup:** the real app (production build) and the real server ran locally in this cloud workspace.
- **Sign-in:** a test-only session for the owner and one for the second (Google) user. Nothing was committed or deployed.
- **Data:**
  - Weather, news, sport and economy came **live** from the same public sources the app uses.
  - Tasks, books, recipes, newsletter, agenda, FPL, health, Duolingo and car used **made-up test data**. Your real accounts and repositories were not touched.
- **Tools:**
  - Playwright with Chromium (free), on all 24 screens × 9 widths: 375, 390 and 430 px, iPhone landscape 844×390, 768, 1024, 1280, 1440 and 1920 px.
  - axe-core (free) for WCAG 2.2 AA.
  - Extra checks: 320 px width, 150 % text, all 6 themes, loading, error, empty, offline and expired-session states, keyboard order, and layout shift.
- **Limits:**
  - There is no real Safari or WebKit here, so iPhone behaviour is emulated with Chromium.
  - The iPhone input zoom is inferred from Safari's documented rule (fields under 16 px zoom in), not watched happening.
  - The `100dvh` toolbar behaviour, the on-screen keyboard and VoiceOver could not be tested for real. Please check those few points on your iPhone after the fixes.
- **Screenshots:** a selection is in `docs/ux-audit/`, with test data only.

---

## 3. Findings

Effort: **S** = under 1 hour, **M** = half a day, **L** = 1–2 days. Devices: 📱 iPhone, 🖥 desktop, iPad = iPad.

### P1: broken or blocking on iPhone or desktop, or a serious accessibility problem

| # | Page | Problem (plain language) | Proposed fix | Devices | Effort |
|---|---|---|---|---|---|
| 1 | Overview + Taken (task form), Nieuws (3 filters), Recepten › Instellingen (1 field) | These fields use 15 px text (13 px in Instellingen). Safari on the iPhone then zooms the whole page in when you tap them, and you have to pinch back out. | One shared field style with 16 px text for every input, drop-down and text box. | 📱 | S |
| 2 | Sport (Overview widget and `/sport/…`) | Team names and scores don't shrink. On iPhone the standings table is cut off on the right: the "Achter" and "Reeks" columns and the highlighted rows run outside the card. At 320 px or with larger text the whole page scrolls sideways. ![](ux-audit/01-sport-stand-afgesneden-390.png) | Long team names wrap or get "…", and less important columns are hidden on narrow screens. Wide tables scroll inside their card, with a visible edge fade. | 📱 | M |
| 3 | All pages (bottom tab bar), Sport | **Zoom and larger text (WCAG 1.4.4/1.4.10):** at 150 % text and at 320 px the page scrolls sideways. The tab labels split mid-word ("Nieuwsbrie‑f", and "Boodschap‑pen" for the second user). ![](ux-audit/02-grote-tekst-en-320px.png) | Tab labels never split: use shorter labels, a smaller font, or icons only when there's no room. Plus fix #2. | 📱 iPad | S–M |
| 4 | Every widget (error state) | When loading fails, the widget says it 3 times: a "Fout" chip, a red box and a grey line. Agenda and Taken then also show their **empty** text ("Geen afspraken…", "Het takenbestand bevat nog geen taken"), which looks like real information. The only way to retry is the small ↻ icon. ![](ux-audit/03-foutmeldingen-390.png) | One error block per widget: one plain sentence plus an "Opnieuw proberen" button. Never show the empty text when loading failed. | 📱 🖥 iPad | M |
| 5 | Overview, Sport, Economie, Recepten | Content jumps while loading. Measured layout shift: Overview 0.59 (iPhone) and 0.40 (desktop), Sport 0.59, Economie 0.50; "good" is under 0.1. If you start scrolling or tapping early, you can hit the wrong task. | Size the skeletons like the real content and reserve the height of charts and tables. | 📱 🖥 | M |

### P2: clearly hurts usability or consistency

| # | Page | Problem | Proposed fix | Devices | Effort |
|---|---|---|---|---|---|
| 6 | Overview | On iPhone the Overview is about **8½ screens** long (7,200 px, 11 widgets). Sport, Economie and Gezondheid only appear after a lot of scrolling. ![](ux-audit/04-overzicht-lengte-390.png) | **Taste choice A** (section 4). | 📱 | M |
| 7 | Bottom tab bar | 3 of the 4 shortcuts (Nieuwsbrief, Agenda, Taken) are already on the Overview. Things you use one-handed or in a shop take more taps: the shopping list needs 3 (Meer → Recepten → Boodschappen), Sport needs 2. | **Taste choice B.** | 📱 | S |
| 8 | Overview (iPhone and iPad) | The order you see differs from the order VoiceOver and the keyboard follow. On screen, Weer comes first; for VoiceOver, the newsletter does (WCAG 1.3.2/2.4.3). | Put the widgets in the same order everywhere, or switch the order in code instead of only visually. | 📱 iPad | M |
| 9 | Nieuws, Boeken, Economie (IMIE periods), Sport, Bakken | Rows of tabs or chips get cut off at the right edge with no sign that you can swipe ("Technologie", "Gest…", "1J", "Premier Lea…"). ![](ux-audit/05-tabs-die-wegvallen-390.png) | Let them wrap onto two lines, or add a fade at the edge; for long lists, use a drop-down on phones. | 📱 | S–M |
| 10 | Every card | Every card has a ↻ refresh button, even cards with nothing live in them: "Taak toevoegen", each task group (5 refresh buttons on `/taken` for one file), the newsletter sections and the recipe lists. ![](ux-audit/09-taken-390.png) | **Taste choice C.** | 📱 🖥 | S |
| 11 | Expired session | When your 8-hour session ends, you land on the sign-in card with no explanation. After signing in you start again on the Overview, not where you were. ![](ux-audit/07-sessie-verlopen-390.png) | Add the line "Je sessie is verlopen. Meld je opnieuw aan." ⚠️ Coming back to the same page means passing the page along to the sign-in step. That touches the sign-in flow, so **I'll ask before changing it**. The message alone does not touch it. | 📱 🖥 | S (message) / M (return) |
| 12 | Recepten (second user) | Navigation is doubled: the bottom tabs **and** a bar on the page both show Recepten · Week · Boodschappen. "Meer" opens an almost empty drawer. ![](ux-audit/06-tweede-gebruiker-dubbele-navigatie-390.png) | Hide the page bar when the bottom tabs already show the same three options. | 📱 | S |
| 13 | Recepten (all sub-screens) | The page title is always "Recepten", including on Week, Boodschappen and Instellingen. The bar on the page is the only clue to where you are. | Give each sub-screen its own title ("Week", "Boodschappen", "Instellingen") with a clear way back. | 📱 🖥 | S |
| 14 | All forms | There's no shared field style. Fields are 42–48 px tall with 15 or 16 px text. A disabled "Toevoegen" looks like a dimmed orange button that still works. `.button-secondary` has a fixed space above it built in. | Base components (Phase 3): one field, one button set (primary, secondary, ghost, danger, icon) and one clear disabled look. | 📱 🖥 | M |
| 15 | Everywhere (styles) | No real scale: 28 different text sizes (10–72 px), 25 different gaps, 14 corner radii and about 780 hard-coded px values. The smallest text, 10–12 px (FPL and sport table headers, the "VOLGEND" and "Verouderd" tags), breaks the project's own rule of at least 13 px. | Design tokens (Phase 3): a 4/8 px spacing scale, about 7 text sizes and 3 radii. Then replace the one-off values. | all | L |
| 16 | FPL page + FPL widget | axe-core, "serious": the "speler in je team" dot has a label screen readers can't use (54×). The fixtures table scrolls but can't be reached with the keyboard. On the Overview, the FPL link's spoken name doesn't match its visible text. | Fix the label, make the table focusable, and align the link text. | 🖥 📱 | S |
| 17 | Light theme "Zand" | 3 labels fall just below the 4.5:1 contrast minimum (4.31–4.41): the current part of the day in Weer, "VOLGEND" in standings, and "Verouderd". | Make those two colours slightly darker in Zand. | all | S |
| 18 | Widgets, tables | Some information is only in a hover tooltip, so you can't see it on an iPhone: the update time ("Bijgewerkt … · klik om te vernieuwen") and table abbreviations (W/G/V, fixture difficulty). | Show a small "bijgewerkt 09:23" line, and add a legend or written-out headings on phones. | 📱 | S–M |
| 19 | Startup (all pages) | Every visit downloads the whole app at once (all 13 pages including Recepten: 626 KB, 194 KB compressed). The two fonts arrive via a chain of requests to Google. Together with a sleeping Render server this makes the first screen slower. | Load each page only when you open it (built into Vite, free). Serve the two fonts from Northstar itself (free, and no extra request to Google). | 📱 🖥 | M |

### P3: polish

| # | Page | Problem | Proposed fix | Devices | Effort |
|---|---|---|---|---|---|
| 20 | Taken, Boeken, Nieuwsbrief | Jargon in the intro texts: "data-repository op GitHub", "elke wijziging is een commit", "takenbestand". | Plain wording, e.g. "Je taken worden bewaard in je eigen GitHub-opslag." | all | S |
| 21 | iPhone landscape | From 760 px wide the app switches to the tablet layout, so in landscape the bottom tab bar disappears and only a few rows remain visible. ![](ux-audit/10-iphone-landscape.png) | Keep the phone layout when the screen is low (height under 500 px). | 📱 | S |
| 22 | Desktop 1920+, iPad 1024 | At 1920 px the content is a centred block about 1,270 px wide, with an empty strip next to the sidebar. At 1024 px (iPad landscape) everything is one long column. ![](ux-audit/11-overzicht-1920.png) | Align the content to the left, next to the sidebar, with a maximum width. Use 2 columns from 1024 px, and optionally 3 from 1600 px. | 🖥 iPad | M |
| 23 | Overview › Weer (desktop) | In the narrow column the forecast for the next days is cut off ("Mot…"). | Show the icon only, with the description as hidden text for screen readers, or let it wrap. | 🖥 | S |
| 24 | Recepten, Boeken | Without a photo, recipes and books show a large grey tile with one letter ("K", "V"). On a desktop grid that's a lot of empty space. | A smaller, calmer placeholder, or a compact card without an image. | 🖥 | S |
| 25 | Sign-in screen | Uses `100vh`. In iPhone Safari the card can sit slightly too low or let the page scroll. The "Aanmelden ↗" arrow suggests an external link. | Use `100dvh`, and a normal arrow or no icon. | 📱 | S |
| 26 | Mobile top bar | The three mascots sit in the top bar of every page, next to the menu button: three extra tap targets and visual clutter. | **Taste choice D.** | 📱 | S |
| 27 | Various | "More" links use three different styles: "Naar FPL", "Alle taken" and "Weerdetails". | One pattern for "more" links, e.g. "Alle … →". | all | S |

### Tap count for the most common tasks (iPhone, from the Overview)

| Task | Now | After the proposals (depends on choice B) |
|---|---|---|
| Check the weather | 0 (first widget) | 0 |
| Tick off a task | 1 tap, after about 1½ screens of scrolling | 1 tap, less scrolling (choice A) |
| Add a task | 3 taps + typing | 3 + typing (with no zoom) |
| Open the shopping list in a shop | 3 (Meer → Recepten → Boodschappen) | **1** with option B2 |
| Today's sport scores | 2 (Meer → Sport), or about 4 screens of scrolling | 1–2 |
| Switch to another page (desktop) | 1 click (sidebar) | 1 |

---

## 4. Taste choices (please choose)

**A. The long Overview on iPhone (#6)**
- **A1. Compact "Today" first (recommended).** Show Weer, Agenda, Taken and Nieuwsbrief in full. The other widgets are shorter by default (key figure plus a "meer" link). Pro: about half the scrolling, same content. Con: you see less detail without tapping.
- **A2. Choose and order widgets yourself.** A setting per device to hide or reorder widgets. Pro: completely your own. Con: more to build and a settings screen to maintain.
- **A3. Leave it as it is**, and only fix the jumping and the order (#5, #8). Pro: nothing changes for you. Con: it stays about 8 screens long.

**B. Bottom tab bar on iPhone (#7)**
- **B1. Keep it:** Overzicht · Nieuwsbrief · Agenda · Taken · Meer. Pro: familiar. Con: duplicates the Overview.
- **B2. Overzicht · Taken · Recepten · Sport · Meer (recommended).** Pro: the things you use away from your desk are one tap away (shopping list via Recepten). Con: Nieuwsbrief and Agenda move to Meer, though they're still the first widgets on the Overview.
- **B3. Pick your own 4** (a per-device setting). Pro: flexible. Con: more to build.

**C. Refresh buttons (#10)**
- **C1. Only on cards with live data (recommended).** Weather, sport and economy keep ↻. Forms, task groups, newsletter sections and recipe lists lose it. Pro: calmer, and you still have control. Con: none.
- **C2. One "Alles vernieuwen" button per page** in the page header, plus "Opnieuw proberen" in error states. Pro: the calmest option. Con: you can't refresh one widget on its own.
- **C3. Leave as is.**

**D. Mascots in the top bar on iPhone (#26)**
- **D1. Only in the menu/sidebar (recommended).** Pro: a calm top bar; they stay one tap away. Con: you see them less often.
- **D2. Keep them, but smaller and as one button.** Pro: the cheerful touch stays visible. Con: still a bit busy.
- **D3. Leave as is.**

---

## 5. Proposed order for Phase 3 and 4 (after your approval)

1. **Phase 3, foundation** (1–2 PRs):
   - design tokens: spacing, text sizes, radii, breakpoints;
   - base styles for fields (16 px), buttons (including the disabled look) and cards;
   - one shared loading, empty and error block. This directly solves #1, #4 (partly), #14 and #15.
2. **Phase 4, one PR per theme or page, P1 first:**
   1. sport tables (#2, #3);
   2. error states (#4);
   3. layout jumps (#5);
   4. tab bar and navigation (#3, #7, #12, #13, choice B);
   5. Overview (#6, #8, choices A and C);
   6. the remaining P2 items;
   7. P3 polish.
3. Every PR comes with before/after screenshots at 390 and 1440 px (iPad when relevant), `npm test` and `npm run build` passing, and an axe check.

No new paid services. Possible free additions:
- the two fonts, served by Northstar itself instead of Google (no new library needed);
- axe-core as a test tool only, which only runs during testing and is never part of the app you use. I'll ask before adding it to the project.
