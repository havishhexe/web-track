# Vortex — user-analytics devtool prototype

A minimal PostHog/Hotjar-style analytics tool: tracking snippet → ingestion API → SQLite → live dashboard.

<img width="1636" height="1080" alt="Picsart_26-07-20_11-02-38-184" src="https://github.com/user-attachments/assets/0c4c88d5-3c92-4e6a-96a6-5b007e4acd18" />

## Run it

```
npm install
python -m pip install -r requirements.txt
npm start
```

Then open:
- Test site (has the tracker embedded): http://localhost:3210/test-site.html
- Dashboard (live stats + click heatmap + event feed): http://localhost:3210/dashboard.html

Open both side by side. Click around, scroll, and focus the email field on the
test site — the dashboard auto-refreshes every 3s and you'll see events land.

The **Page performance · pandas** dashboard table is calculated in Python from
the SQLite event store. It reports page views, unique visitors, clicks, average
maximum scroll depth per visitor, and the share of visitors with a click or
scroll on that page. Install `requirements.txt` before starting the server.
If Python is not available as `python`, set the `PYTHON` environment variable
to the Python executable before running `npm start`.

## How it's wired

- `public/tracker.js` — the embeddable client SDK. Tracks pageviews, clicks
 (with coordinates, for heatmaps), scroll depth, and form-field focus
 (field name only, never values). Batches events and flushes via
 `sendBeacon`/`fetch` every 3s or on page hide.
- `server.js` — Express ingestion API (`POST /api/collect`) + query APIs
 (`GET /api/stats`, `GET /api/events`), backed by SQLite (`better-sqlite3`).
- `analytics.py` — pandas-backed per-page visitor, click, scroll, and
 engagement analysis exposed through `GET /api/analytics/pandas`.
- `public/dashboard.html` — polls the stats/events APIs and renders pageview/
 click/session counts, a canvas-based click heatmap, top pages, and a live
 event feed.
- `public/test-site.html` — dummy landing page with nav links, a CTA, a
 feature grid, and a signup form, so every event type has something to fire on.

## Embedding on a real site

Drop this before `</body>`:

```html
<script src="http://localhost:3210/tracker.js" data-site-id="your-site-id"></script>
```

Each site gets its own `data-site-id`, which is how events get scoped per
customer in the stats queries.

## Where this goes next (production path)

- Swap SQLite → **ClickHouse** once event volume grows past what a single
 file can handle (this is what PostHog runs on).
- Add a Redis queue in front of `/api/collect` so ingestion doesn't block on
 writes during traffic spikes.
- Add **rrweb** to the tracker for full session replay (DOM diffs, not
 video — cheap to store).
- Add auth: real per-site API keys instead of a trusted `siteId` string.
- Move dashboard to React once you want filters, date ranges, funnels, etc.
