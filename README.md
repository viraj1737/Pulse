# PULSE — Expense Tracker

A website + installable PWA for personal finance, styled after the PULSE concept: obsidian stage, cream app surfaces, dark pulse chart and a champagne-gold signal colour. Curves follow Apple's continuous-squircle language with progressive `corner-shape: squircle` support.

## Run

**Chrome app (standalone extension window, no website/server needed):**

1. Open `chrome://extensions`
2. Enable **Developer mode**
3. Click **Load unpacked** and select the `extension/` folder
4. Click the PULSE toolbar icon — it opens as its own app window with no address bar

The Chrome app stores everything in `localStorage`, categorises merchants offline, learns from corrections and exports data as JSON.

**Desktop app (standalone, no browser/website needed):**

```bash
npm install
npm run electron          # launch the app
npm run dist:mac          # build dist/PULSE-1.0.0-arm64.dmg
```

The Electron shell starts the Express API inside the app process on an ephemeral local port, so there is no external server or browser address bar. The DMG is unsigned unless a Developer ID certificate is configured; macOS will ask for a one-time “Open anyway” on first launch.

**Web / development server:**

```bash
npm start                 # http://localhost:4000
```

MySQL is used when reachable; otherwise the app runs on an in-memory relational engine with seeded data.

## Website

- Fixed glass navigation with pointer sheen, scroll progress and active-section tracking.
- Hero with live product mockup, count-up figures and a gentle parallax.
- Feature, AI, sync and download sections with scroll reveals, shimmer and fluid gradient orbs.
- **Download app** uses the browser install prompt when available and falls back to a QR / install guide. **Download data** exports the current ledger as JSON.

## Adaptive AI manager

Built-in `AIService` classifies merchants, learns from corrections and generates insights. No external key is required.

- `POST /api/ai/classify` — category, confidence, reason and source (`learned`, `rules`, `llm`, `heuristic`).
- `POST /api/ai/learn` / `PATCH /api/transactions/:id/category` — corrections become persistent rules.
- `POST /api/ai/autocategorize` — re-sorts untidy entries.
- `GET /api/ai/insights` — top category, anomalies, projected month-end spend.
- Set `OPENAI_API_KEY` on the server to enable optional model-assisted classification; local rules remain the fallback.

The transaction form can leave the category blank (“AI decides”), and CSV imports are categorised automatically.

## Other API

| Method | Route | Purpose |
| --- | --- | --- |
| GET | `/api/health` | Status |
| GET | `/api/metrics` | Derived metrics |
| GET | `/api/accounts` | Linked accounts |
| GET | `/api/transactions?category=&range=` | Filtered ledger |
| POST | `/api/transactions` | Record a transaction |
| POST | `/api/transactions/import-statement` | Bulk import |
| POST | `/api/user/setup-real-account` | Configure account |
| POST | `/api/sql-query` | Read-only SELECT engine |
| POST | `/api/bank/link` | Simulate open-banking link |

## Structure

```
server.js                     Express entry point
src/config/db.js              MySQL pool + relational memory store and seeds
src/services/aiService.js     Adaptive categorisation, learning and insights
src/services/bankingService.js Ledger, filters, parser
src/controllers/              Request handlers (incl. aiController)
src/routes/api.js             Routes
public/index.html             Website, app UI and client logic
public/sw.js                  Network-first PWA service worker
public/manifest.json          Installable app metadata
schema.sql                    Reference MySQL schema
```
