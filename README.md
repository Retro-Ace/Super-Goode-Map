# Super Goode Web Map

Static restaurant map for Phil Goode's reviews, built as a GitHub Pages site with no backend.

<p align="center">
  <img src="./assets/images/branding/super-goode-info.png" alt="Super Goode Map promo graphic" width="900" />
</p>

## Overview

The site turns Phil Goode's review posts into a browsable restaurant map and list that works on desktop and mobile. Visitors can search by restaurant name, city, or dish, filter by score, sort results, watch review videos, and tap `Get directions` to open Google Maps.

## Current Project State

As of 2026-12-03, the shared dataset contains **527 locations**: **525 business-coordinate points** and **two explicitly approximate area pins, Casazza in Wrigleyville and Dear Phal in Lansing**.

- December batch: 15 new locations and two newer reviews on existing pins; 510 other public records preserved.
- Score tiers: 40 at 9.0+, 346 in 8.x, 138 in 7.x, and three below 7.0.
- All 527 have coordinates and review URLs; 526 have subtitles/`googlePlaceUrl`; 282 have stored `directionsUrl`.
- Source types: 426 `structured-data`, 58 `sheet`, 43 `manual`.
- Hello Shawarma: crispy chicken wrap 7.2, retaining the earlier Bashka 9.0 review in notes. Tony and Tina's Deli: Thanksgrinder 8.4, retaining the earlier Italian sub 8.4 review in notes.
- The Slice Spot: cheese 7.6 (primary map score), Chi-town 7.9, garlic white 7.8, Jersey 7.7. Hubby's Dog House: overall dogs rating 8.0. Kuma's 5.5 applies to the reviewed Sleep Burger.
- Dear Phal's Lansing pin is area-only. Its [ordering page](https://linktr.ee/DearPhal) provides pickup details after ordering. Casazza's [ordering page](https://www.hotplate.com/casazzahousepizza) provides its pickup instructions; neither area pin claims an exact kitchen address.
- The mobile app consumes this repository's root `locations.json`. Fully close/reopen a running app online to load the new collection. Cached/bundled offline data may be older; no new app binary is required.
- [December 3 review list and publication details](docs/updates/2026-12-03-map-data.md); [October 24 update history](docs/updates/2026-10-24-map-data.md).

Current source-of-truth layout:

- Canonical dataset: [`data/locations.json`](data/locations.json)
- Required mirror: [`locations.json`](locations.json)
- CSV export: [`super_goode_locations.csv`](super_goode_locations.csv)
- Embedded fallback snapshot: [`index.html`](index.html)

The app first tries `./data/locations.json`, then falls back to `./locations.json`, and finally uses the embedded snapshot in `index.html` if the shared JSON files cannot be loaded.

## Map background

The web map uses the standard OpenStreetMap tile layer with visible attribution. This replaces the previous CARTO background that returned API-key-required images during publication checks. Search, pins, popups and map controls keep their existing behavior.

## What The Site Does Now

- Renders restaurant pins on a Leaflet map with score-tier colors
- Shows a card list with score, subtitle, address, review link, and map actions
- Searches across restaurant name, city, and dish or subtitle text
- Supports case-insensitive normalized matching for search terms
- Filters by score and sorts by highest score, lowest score, A to Z, or nearest to the user
- Uses `Get directions` with the current priority: `googlePlaceUrl` -> `directionsUrl` -> generated Google Maps fallback
- Opens review videos in a new tab
- Includes a true mobile full-map mode with `Show full map` / `Show list`

## Mobile Experience

The current mobile web layout is intentionally map-first and compact:

- white top branding bar with the current headshot and logo assets
- shorter map block for better search and results visibility
- on-map overlay `Fit` and `Locate` buttons
- dark controls block for search, score filter, and sort
- white scrolling results area with dark restaurant cards

Important mobile behavior details:

- the on-map `Locate` button recenters and zooms to the user's location only
- it does not turn on nearby filtering or reduce the visible result count
- the desktop controls still keep the larger inline location buttons

## Analytics

Google Analytics 4 is installed directly in [`index.html`](index.html) with a guarded helper so blocked analytics requests do not break the site.

The current custom events are:

- `watch_review_click`
- `directions_click`
- `locate_click`
- `fit_pins_click`
- `restaurant_pin_open`
- `restaurant_card_open`
- `search_used`
- `score_filter_changed`

The current wiring tracks the real UI surfaces in the live web map:

- review clicks from cards and map popups
- directions clicks from cards and map popups
- mobile overlay `Locate` and `Fit`
- desktop locate and fit controls
- map popup opens
- card `Show on map` actions
- debounced search usage
- score filter changes

## Data Model

The canonical JSON dataset currently uses:

- `name`
- `score`
- `subtitle`
- `address`
- `city`
- `state`
- `lat`
- `lng`
- `googlePlaceUrl`
- `directionsUrl`
- `reviewUrl`
- `sourceType`
- `confidence`
- `notes`

`googlePlaceUrl` is now the preferred Google Maps field. `directionsUrl` remains the stored fallback when present, and the UI still generates a final Google Maps fallback at runtime when needed.

## Intake And Sync Workflow

### Manual Intake

Use [`admin/add-review.html`](admin/add-review.html) to generate a valid JSON snippet for a new restaurant.

1. Enter the restaurant details in the helper.
2. Include `googlePlaceUrl` when a real Google Maps place or share URL is available.
3. Keep `directionsUrl` as the fallback field when needed.
4. Paste the generated object into [`data/new-reviews.json`](data/new-reviews.json).
5. Run `node scripts/update_locations.js`.
6. Run `node scripts/refresh_static_artifacts.js`.
7. Review the diff, then commit and push.

### Google Sheet Sync

The repo also supports approved-row intake from a published Google Sheet CSV, including the current Google Form workflow that now sends both additions and removals through the same sheet.

1. Publish the sheet as CSV.
2. Store the CSV URL in the `GOOGLE_SHEET_CSV_URL` GitHub secret.
3. Run [`.github/workflows/sync-sheet.yml`](.github/workflows/sync-sheet.yml) manually or let the hourly schedule run.
4. Set `Request Type` to `Add location` for normal add/update intake, or `Remove location` for exact-location removals.
5. The workflow filters to approved rows, blocks obvious temporary add entries, accepts optional Google Maps place/share URL headers, geocodes missing coordinates when possible, writes the shared JSON files, refreshes the CSV and embedded fallback snapshot, and commits the updated data back to the repo.

Removal safety rules:

- same-name restaurants at different addresses are treated as different locations
- remove requests only delete an exact matched location
- remove matching prefers review URL first, then exact name + address + city + state, then tight coordinate match
- a remove row will not delete every location for a chain or same-brand restaurant name

Supported place-link header variants include:

- `Google Maps URL`
- `Google Place URL`
- `Google Maps Place URL`
- `Place URL`
- `Maps URL`

### Sponsor Ads Publishing

Sponsor ads use a separate static feed and image folder from the restaurant dataset. Use [`SPONSOR_ADS_PUBLISHING_WORKFLOW.md`](SPONSOR_ADS_PUBLISHING_WORKFLOW.md) for the Google Form -> Sheet -> GitHub Action workflow that publishes `sponsor-ads/sponsor-ads.json` and `sponsor-ads/images/`.

## Refreshing Static Artifacts

Run `node scripts/refresh_static_artifacts.js` whenever [`data/locations.json`](data/locations.json) changes.

That refresh keeps these files aligned:

- [`locations.json`](locations.json)
- [`super_goode_locations.csv`](super_goode_locations.csv)
- the embedded `DATA` snapshot in [`index.html`](index.html)

The sheet-sync workflow now uses that same refresh path before committing, so approved add and remove requests can keep the JSON mirror, CSV export, and embedded fallback snapshot in sync automatically.

The CSV export keeps its existing header order and legacy columns while exporting current dataset fields like `googlePlaceUrl`. Review-specific metadata is preserved only when normalized name, street address and review shortcode match, preventing older review dates or media from being copied into a repeat visit or a different branch. CSV media paths identify an optional local archive; archive videos/thumbnails are not uploaded as part of this site update.

## Repository Structure

In this repo, `data/locations.json` is the canonical dataset, `locations.json` is the mirror fallback, and `super_goode_locations.csv` is an export artifact.

- [`index.html`](index.html): static app shell, mobile and desktop UI, and embedded fallback data
- [`data/locations.json`](data/locations.json): canonical dataset
- [`locations.json`](locations.json): required mirror fallback
- [`super_goode_locations.csv`](super_goode_locations.csv): export-only CSV view of the current dataset
- [`admin/add-review.html`](admin/add-review.html): manual intake helper
- [`scripts/update_locations.js`](scripts/update_locations.js): merges new rows into the canonical dataset
- [`scripts/sync_sheet.js`](scripts/sync_sheet.js): downloads and sanitizes approved sheet rows
- [`scripts/location_enrichment.js`](scripts/location_enrichment.js): place-link, directions fallback, and geocoding helpers
- [`scripts/refresh_static_artifacts.js`](scripts/refresh_static_artifacts.js): mirror, CSV, and embedded fallback refresh
- [`assets/images/branding/`](assets/images/branding): current branding and promo assets

## Hosting And Deployment

This project is hosted as a static GitHub Pages site directly from the repository.

- no backend
- no database
- no build pipeline
- committed JSON files are the live shared dataset
- GitHub Actions handles data ingestion automation, not app hosting

