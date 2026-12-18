# ADR 0004: Steam data sync, charts and the three-tab layout

Status: accepted. Date: 2026-11-06. Covers plan Phases 3 and 4.

## UI: three tabs (user request, replaces the plan's five pages)
**Suggest** (study workflow: suggestions, report, Studies, LLM button, JPG export) · **Charts** ·
**Data** (all dataset updates, including language lookups, which moved out of Settings). Settings
(gear) keeps folders, floor, offline mode, request rate and keys. Tabs stay mounted once
opened, so switching keeps the current game and filters. The URL hash selects the tab.
Charts are lazy-loaded (Recharts).

## Steam endpoints (verified live 2026-11-06)
| Data | Endpoint | Key | Notes |
|---|---|---|---|
| Reviews | `IUserReviewsService/GetAppReviews` | no | must send `languages:["all"]`; without it Steam returns English-only totals (128,498 vs 252,733 for Vampire Survivors). With it, counts match the legacy dataset's definition (positive + negative, all languages). |
| Price, release date, languages, type | store `appdetails?filters=basic,price_overview,release_date&cc=us` | no | undiscounted `initial` USD price is used |
| Tags | SteamSpy `appdetails` | no | voted user tags, top 20, ~1 req/s |
| New AppIDs | `IStoreService/GetAppList` | **yes** | keyless returns 403; the old `ISteamApps/GetAppList` is gone (404) |

## Storage: observations, never catalog writes
Every fetch appends an observation (`store` / `reviews` / `tags` / `listed`) to
`<data>/observations/steam-<pc>.jsonl`. Reads merge all PCs' files incrementally (half-synced
last lines are skipped until complete). The in-memory catalog is the legacy import overlaid with
the newest observation per kind, plus newly discovered games. The SQLite catalog stays
read-only, so this remains safe for several PCs on one shared drive (ADR 0003). The full review
history is kept for the per-game trend chart.

## Ranks
The legacy rank and percentile were reverse-engineered and verified on all 15,521 records:
- **population** = games of that release year with at least 20 reviews;
- **rank** = position by estimated revenue (ties in source order);
- **percentile** = `round(100 × (N − rank + 1) / N, 2)`.

Ranks are now always recomputed over the local catalog. For untouched data they are identical
to the legacy values (tested), so legacy parity holds. Once data changes, ranks move and the UI
labels them "local catalog". The imported legacy rank is kept alongside.

## Jobs
One bounded background worker with per-provider rate limits: `store_requests_per_minute`
(default 35) for store and reviews, 1.2 s for SteamSpy, and 1 s for the app list. It backs off
exponentially on 429 and 5xx, honouring `Retry-After`, with at most 4 attempts. It can be
cancelled and resumes on the next run. Every job has a preview (games, requests, time) before
it starts.
- **Refresh**: scope qualified / all / Studies, release years, parts (reviews, store, tags),
  skip games updated within N days (default 7), optional limit.
- **Discover**: lists AppIDs above the highest known one ("since the last AppID", as requested;
  the UI notes that AppID order is not release order). It screens each with one reviews call:
  a game whose `reviews × 45 × $70` is below the floor is skipped. Promising ones get store info,
  then tags if they qualify.
- **Languages**: store info for games without language data. **Single AppID**: everything for
  one game, including AppIDs not yet in the catalog.

## Late releases and set-aside games (0.4)
A screened AppID that does not enter the catalog is **set aside** for one of two reasons:
- *unreleased*: no reviews yet, coming soon, or no store page;
- *below the floor*: released, but its reviews can't reach the floor.

Non-games (soundtracks, tools) are excluded for good. Three paths handle set-aside games,
ordered by how often they run:
1. **Add new games** (frequent, fast): AppIDs above the newest known, plus a capped re-check (200
   per run by default) of *unreleased* games first seen within the last year and not checked in
   14 days. This catches the common case of a store page going up before release.
   Before that, it reads Steam's list of apps changed in the last 14 days (a few app-list
   requests, nothing saved) and re-checks first any unreleased game changed *after* its last
   check: a launch updates the app's last-modified time, so a game screened a week before launch
   is picked up right after it, not up to 14 days later (regression: Defilade, AppID 5246700).
2. **Update existing games**: only games already in the catalog (unchanged).
3. **Deep check** (about once a year, separate button, can take hours):
   - uses `IStoreService/GetAppList` with `if_modified_since` (default: the last 365 days) to
     find games *changed* on Steam, including old AppIDs that released late;
   - screens those not yet known, or changed since they were last checked;
   - optionally re-checks every set-aside game last checked over 30 days ago.

   A completed run records a `deep_check_completed` marker, shared through the data folder.
   The preview shows the known part; the scan's size is only known while it runs, so the button
   stays enabled even when nothing is known yet.

On the Suggest tab, filters the user hasn't touched follow the data: new release years appear
ticked, and the default "worst rank" grows with the yearly populations. Fields the user changed
are kept.

## Charts (dataviz method)
Single-hue blue (`#3987e5`). The only second series is Studies, in orange (`#d95926`) on the
price scatter. Both were validated on the app's dark panel (#111823): CVD ΔE 26.8, contrast ≥ 3:1.
- 24 px bars with rounded data ends; hairline grid; log axes ticked at powers of ten.
- A tooltip on every mark, a table view on every chart, and no dual axes.
- A scope line with counts, the "as of" time and the estimate model.
- The scatter is a deterministic sample of at most 1,500 points (Studies always shown); clicking
  a dot opens the game.

## Deferred
- LLM research (Phase 5): waiting for the user's list of fields and their provider/key choice.
- Desktop hardening (Phase 6 remainder): backup/restore UI, single-instance guard, code signing.

## Addendum: release timeline (recent releases)
The Steam market changes fast, so the Charts tab opens with a timeline: each game is a dot on its
exact release date (x) and estimated revenue (y, log). Its own date range defaults to the last 3
months (1/3/6/12-month presets or custom dates) and replaces the year chips; the other scope
controls apply. Exact dates come only from Steam store refreshes ("Jul 21, 2025", parsed in
`domain/timeline.py`). The legacy import has the year only, so those games are counted as
"no exact release date" and never guessed onto a day. API: `POST /api/charts/timeline`.

Timeline interaction: drag a box on the plot to zoom (time and revenue; a flat drag zooms time
only), "Reset zoom" or double-click to undo; a new range or data resets it. The hovered dot is
enlarged and ringed. Game names in its table open the game like a dot click. Opening a game from
a chart pushes a history entry (tab clicks only replace it), so Back / the mouse back button
returns to the Charts tab at the same scroll position; the app also handles mouse button 3 itself
for the embedded window.
