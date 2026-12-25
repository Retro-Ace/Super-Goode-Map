# Super Goode Web Map

Static restaurant map for Phil Goode's reviews, built as a GitHub Pages site with no backend.

<p align="center">
  <img src="./assets/images/branding/super-goode-info.png" alt="Super Goode Map promo graphic" width="900" />
</p>

## Overview

Explore Phil Goode’s restaurant reviews on the [Super Goode Map](https://retro-ace.github.io/Super-Goode-Map/). Find a dish nearby, watch the review, save a place or share the exact pin.

## Current Project State

As of December 25, 2026, the [map](https://retro-ace.github.io/Super-Goode-Map/) covers **536 locations**. The [December 25 review list](docs/updates/2026-12-25-map-data.md) includes nine new places and a return to Windy City Burger Social Club.

- The Windy City Cheesesteak scored 8.4. The April Smash Burger review and its 8.3 rating remain in the same listing’s notes.
- Sonora Dogz has separate scores for the Original (8.3) and Norteño (8.0). The pin marks the [seasonal truck’s Maywood stop](https://linktr.ee/sonoradogz). Check its schedule before traveling.
- All 536 locations have coordinates and review links. Of these, 534 point to business locations, including the seasonal stop. Casazza in Wrigleyville and Dear Phal in Lansing have explicitly approximate area pins.
- The collection has 40 ratings of 9.0 or higher, 350 in the 8s, 143 in the 7s and three below 7.0.
- 535 listings have subtitles and 535 have `googlePlaceUrl`. Another directions field, `directionsUrl`, is populated on 282 listings.
- There are 426 `structured-data`, 58 `sheet` and 52 `manual` records.
- [Dear Phal](https://linktr.ee/DearPhal) and [Casazza](https://www.hotplate.com/casazzahousepizza) provide pickup instructions through their ordering pages.
- The mobile app reads the root `locations.json`. Fully close and reopen it online for fresh reviews. Cached and bundled offline copies may be older.
- Earlier releases include the [December 3 reviews](docs/updates/2026-12-03-map-data.md) and the [October 24 update](docs/updates/2026-10-24-map-data.md).

Current source-of-truth layout:

- Canonical dataset: [`data/locations.json`](data/locations.json)
- Required mirror: [`locations.json`](locations.json)
- CSV export: [`super_goode_locations.csv`](super_goode_locations.csv)
- Embedded fallback snapshot: [`index.html`](index.html)

The web map first tries `./data/locations.json`, then falls back to `./locations.json`, and finally uses the embedded snapshot in `index.html` if the shared JSON files cannot be loaded.

## Explore the map

- Tap a numbered group to zoom in. The ring shows the highest score tier in the group. A gold ring means at least one review scored 9.0 or higher. Move the map and choose **Search this area** to limit the list to the visible region.
- Search in either order, such as `Chicago pizza` or `pizza Chicago`. Choose from 12 food categories based on restaurant names and review descriptions. Combine them with the minimum score, **Top picks** (9.0 and up), **Latest** or **Near me**. **Pick for me** chooses from the current results.
- **Nearest to me** sorts by distance. **Near me** limits results to 10 miles. On desktop, **Use my location** also applies this limit. On mobile, the location button only recenters the map. Use **Fit pins** to see all matches.
- Tap a review cover to watch the video. Six locations have an earlier visit with its own dish, rating, date and review link. Use the heart to save places in this browser. Share a place to open its pin directly with a `#place=` link.
- On mobile, switch between **Full map** and **Show list**. Expand results with the chevron or swipe the results heading. Keyboard users can skip straight to search or move between markers with the arrow keys.
- **Directions** opens Google Maps. For 12 checked street-number conflicts, the web map uses the reviewed street address. Pop-ups, food trucks and approximate pickup areas have separate visit guidance.

The site uses Leaflet with OpenStreetMap tiles and visible attribution. Results load in batches of 24. Review dates and previous visits are keyed by post ID in `assets/map/review-media.js`. For new reviews, add a web-optimized cover in `assets/map/covers/` and the corresponding date separately from the restaurant refresh. Reviews without this metadata keep a video link and sort after dated reviews in **Latest**.

## Analytics

The hosted map loads Google Analytics 4 from `index.html` and uses guarded event handlers in `assets/map/browse.js`. Local previews skip the analytics tag.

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

For standard directions, `googlePlaceUrl` is the preferred Google Maps field. `directionsUrl` remains the stored fallback when present, and the UI still generates a final Google Maps fallback at runtime when needed.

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

The CSV export keeps its existing header order and legacy columns while exporting current dataset fields like `googlePlaceUrl`. Review-specific metadata is preserved only when normalized name, street address and review shortcode match, preventing older review dates or media from being copied into a repeat visit or a different branch. The CSV media paths describe an optional archive. The web map uses separate WebP covers. Original videos and full-resolution covers stay outside the site.

## Repository Structure

In this repo, `data/locations.json` is the canonical dataset, `locations.json` is the mirror fallback, and `super_goode_locations.csv` is an export artifact.

- `index.html` contains the page shell and embedded location fallback.
- `assets/map/` contains the map and list logic, styles, review metadata, optimized brand images and 542 review covers.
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

