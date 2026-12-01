# Website Performance Audit Platform

Local platform for URL discovery and performance audits across multiple websites.
- Register multiple websites.
- Discover sitemap URLs from `robots.txt` and common WordPress sitemap paths.
- Recursively parse sitemap indexes and child sitemaps.
- Deduplicate and persist discovered URLs in PostgreSQL.
- Browse discovered URLs and discovery status from a React dashboard.
- Run manual mobile and desktop performance scans with Google PageSpeed Insights.
- Track progress and review historical Lighthouse scores and metrics in the dashboard.

## Architecture

- Frontend: React + Vite + Tailwind CSS
- Backend: Node.js + Express
- Database: PostgreSQL
- Queue: BullMQ + Redis
- Local-only: services bind to `127.0.0.1`; no authentication because this is intended for a trusted local machine.

## Start and stop the stack with Make

Use GNU Make and Docker Compose 2.24 or newer. Set `PSI_API_KEY` in `backend/.env` for the scan worker. From the project root in Bash or WSL:

```bash
make start
make status
make logs SERVICE=api
make stop
```

To manage the two parts independently:

| Service | Start | Stop |
| --- | --- | --- |
| Dashboard | `make start-frontend` | `make stop-frontend` |
| API, scan worker, PostgreSQL, and Redis | `make start-backend` | `make stop-backend` |

The dashboard can start before the backend. Website data and scans become available once the backend starts.

You can also run `make run` and `make stop` directly in each VS Code terminal. In `frontend/`, these commands manage the dashboard. In `backend/`, they manage the API, scan worker, PostgreSQL, and Redis.

Open the dashboard at http://127.0.0.1:5173 and the API health check at http://127.0.0.1:4002/api/health. Compose waits for PostgreSQL, applies database migrations at API startup, and serves the dashboard. The existing PostgreSQL and Redis volumes are reused when you run from the same Compose project.

`make start` includes the PageSpeed Insights worker. Use `make logs SERVICE=worker` to inspect its output. The dashboard sends API requests through its own origin in Docker, so the frontend does not need a local `.env` for this setup.

If the Docker API port is in use, run `APP_API_PORT=4003 make start-backend`. If a local Vite process is already using port 5173, stop it or run `APP_UI_PORT=5175 make start-frontend` and open http://127.0.0.1:5175. Use the same port settings on future Docker starts.

`make stop` stops all services, including the worker. `make down` removes the containers and network while keeping the data volumes. Use `make restart` to rebuild the images and then restart the full stack. A build failure leaves any running containers in place.

## Manual development setup

Use this setup to run the API, frontend, and worker directly with Node.js. The base `docker compose up -d` command starts PostgreSQL and Redis.

From `backend/` or `frontend/`, `make dev` runs that directory's `npm run dev` in the current terminal. The backend applies database migrations before starting. If a schema change arrives while the dev server is running, run `make migrate` from `backend/`. The local API uses http://127.0.0.1:4003 and the local dashboard uses http://127.0.0.1:5176. Run both commands in separate terminals with PostgreSQL running, and use Ctrl+C to stop each one. To use different ports, pass the same `DEV_API_PORT` and `DEV_UI_PORT` values to both commands. If the Docker API exits during startup, run `make logs` from `backend/` to see its output.

### Prerequisites

- Node.js 22.19 or newer
- npm
- Docker Desktop with Docker Compose (recommended for PostgreSQL and Redis)

## 1. Start PostgreSQL and Redis

From the project root:

```powershell
docker compose up -d
```

PostgreSQL is exposed on `localhost:5433` to avoid conflicting with a local PostgreSQL service on port 5432.
Redis is exposed on `localhost:6380` to avoid a local Redis conflict on 6379.

## 2. Configure the backend

```powershell
cd backend
Copy-Item .env.example .env
npm install
npm run db:migrate
npm run dev
```

In Bash or WSL, use `cp -n .env.example .env` in place of `Copy-Item` to preserve any existing settings.

Backend API: http://127.0.0.1:4000 by default. If port 4000 is occupied, set `PORT=4001` in `backend/.env` and `VITE_API_BASE_URL=http://127.0.0.1:4001/api` in `frontend/.env`.
Health check: http://127.0.0.1:4000/api/health

If you already have PostgreSQL on port 5432 and prefer using it, update `DATABASE_URL` in `backend/.env`.

## 3. Start the frontend

Open another PowerShell window:

```powershell
cd frontend
Copy-Item .env.example .env
npm install
npm run dev
```

Open http://127.0.0.1:5173

In Bash or WSL, use `cp -n .env.example .env` here too.

## 4. Use the application

1. Enter a website name and origin, e.g. `embedUR` and `https://embedur.ai`.
2. Optionally enter a known sitemap URL. If blank, the backend checks `robots.txt`, `/sitemap_index.xml`, `/wp-sitemap.xml`, and `/sitemap.xml`.
3. Select **Add website**.
4. Open the website card and select **Discover URLs**.
5. Discovery recursively follows sitemap indexes and stores same-host URLs.
6. Use the URL table to search and inspect discovered pages.

## 5. Enable performance scans

1. Enable the PageSpeed Insights API and create an API key using [Google's setup guide](https://developers.google.com/speed/docs/insights/v5/get-started).
2. Add `PSI_API_KEY=your_key_here` to `backend/.env`. Keep it in the backend environment. The worker defaults to Redis at `127.0.0.1:6380` and accepts `REDIS_HOST` and `REDIS_PORT` overrides.
3. From `backend`, run `npm install` and `npm run db:migrate`, then restart the API with `npm run dev`. The migration adds scan tables and preserves existing websites and discovered URLs.
4. In another terminal, run `npm run worker` from `backend` and leave it running.
5. Open **Scans** and select a website. Choose all discovered URLs or use the **URL tree** to check individual pages and branches. When you search the tree, branch checkboxes apply to the matching pages, and previous selections stay checked. Review the selection before starting. Each URL uses two analyses before retries.
6. Select a run from **Scan history**, then switch between **Mobile** and **Desktop**. Search the scanned URLs or select **View** to open an individual report. The report can switch devices for the same URL.

New reports keep the complete Lighthouse response and offer a JSON download. **Full Lighthouse report** uses Google's [open-source report renderer](https://github.com/GoogleChrome/lighthouse/tree/main/report) to display the returned metrics, audit tables, screenshots, environment, and treemap. It can also open in its own tab. The public PageSpeed Insights API may omit Agentic Browsing and other details present in Google's own UI. Historical scans continue to display their saved data in the summary.

For real-user measurements, enable the [Chrome UX Report API](https://developer.chrome.com/docs/crux/api) for the worker's Google Cloud key. Set `CRUX_API_KEY` in `backend/.env` if it uses a separate key. Without that setting, the worker tries `PSI_API_KEY`. Metrics are stored with each new report, separately for the URL and its origin when available.

Use the actions on each **Scan history** row to view results, pause queued analyses, resume a paused scan, stop unfinished analyses, or export the run. Analyses already in progress can finish while paused. Stopping retains saved results. **Export Excel** downloads a snapshot with summary, Mobile, Desktop, Audits, Field Data, and Report JSON sheets.

Transient API failures receive up to three total attempts with exponential backoff. A run is marked **Failed** if any analysis fails after its attempts. Successful results in that run remain available. While the worker is stopped, queued work stays in PostgreSQL and resumes when the worker restarts.

## API endpoints

- `GET /api/health`
- `GET /api/websites`
- `POST /api/websites` — `{ "name": "embedUR", "baseUrl": "https://embedur.ai", "sitemapUrl": null }`
- `GET /api/websites/:id`
- `DELETE /api/websites/:id`
- `POST /api/websites/:id/discover`
- `GET /api/websites/:id/urls?page=1&limit=50&search=about`
- `GET /api/websites/:id/urls/tree` — discovered URL IDs and paths for the scan picker
- `GET /api/websites/:id/discovery-runs`
- `POST /api/websites/:id/scans` — send `{}` for all discovered URLs, `{ "urlIds": ["123", "456"] }` for selected URLs, or `{ "urlId": "123" }` for one URL
- `GET /api/websites/:id/scans` — scan history and progress
- `PATCH /api/websites/:id/scans/:scanId/control` — send `{ "action": "pause" }`, `"resume"`, or `"stop"` as the action
- `GET /api/websites/:id/scans/:scanId/export.xlsx` — download the selected scan workbook
- `GET /api/websites/:id/scans/:scanId?page=1&strategy=mobile&search=about` — scan summary and paginated results, with optional device and URL filters
- `GET /api/websites/:id/scans/:scanId/results/:resultId` — individual Lighthouse report
- `GET /api/websites/:id/scans/:scanId/results/:resultId/lighthouse.html` — standalone Lighthouse lab report for a saved result

## Notes and safeguards

- Sitemap discovery only finds URLs published in reachable sitemap files. Orphan pages, pages excluded from sitemaps, authenticated pages and pages blocked by the source may not be discovered.
- Only HTTP/HTTPS URLs on the registered website's hostname are stored. External URLs in a sitemap are ignored.
- The backend rejects non-public IP literals and localhost/private hostnames to reduce SSRF risk. Do not expose this unauthenticated local service to a network.
- The default discovery ceiling is 50,000 URLs and 100 sitemap documents per run. These are configurable in `backend/.env`.
- URL discovery is synchronous. Performance scans run in the background through the worker.

## Troubleshooting

- If port 5433 or 6380 is busy, change the host-side port in `docker-compose.yml`.
- If the API cannot connect to PostgreSQL, verify `docker compose ps` and `DATABASE_URL`.
- If the frontend cannot reach the API, verify backend is running on port 4000.
- If a sitemap fails, inspect the discovery run's warnings and confirm the sitemap is publicly accessible.
