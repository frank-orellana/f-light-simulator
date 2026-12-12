# f-light server

Cloudflare Worker + D1. For now it only receives anonymous usage telemetry and client
error reports (`POST /v1/events`, `GET /v1/health`). Error reports (`type: 'error'`) go to
the `errors` table, everything else to `events`.

Events of a type the server does not know yet (from a newer client) are skipped, not the
whole batch: the rest are stored, and the skipped ones counted per type in `skipped_events`.
`GET /v1/health` lists them (`skippedEvents`): a type there means the server needs updating.

## Layout (kept portable)
- `src/app.ts`: builds the Hono app: CORS, JSON 404 and 500, and mounts each router under
  `/v1`. Runs on Workers today and on Node unchanged.
- `src/routes/`: one router per area of the API, e.g. `events.ts` (telemetry). Each takes
  `AppDeps` (stores, clock, rate limiter) and nothing platform-specific.
- `src/http.ts`: shared by routes: `apiError`, `rateLimit`, `readJson`.
- `src/stores/`: storage interfaces, gathered in `Stores`, plus in-memory versions for tests.
- `src/d1/`: the D1 versions of the stores. With `src/index.ts`, the only code that knows
  Cloudflare; moving to Node means a Postgres or SQLite twin of this folder.
- `src/index.ts`: the Workers entry point (bindings, daily cleanup cron).
- `migrations/`: plain SQL, applied with wrangler.

### Adding an endpoint
1. If it keeps data: an interface in `src/stores/` (added to `Stores` and `memoryStores`),
   a D1 version in `src/d1/` (added to `d1Stores`), and a migration.
2. A router in `src/routes/`, mounted in `createApp`. Validate input with shared code in
   `packages/core` when the client builds the same data.
3. Errors: `apiError(c, status, 'code')` gives `{ "error": "code" }`. Clients branch on the
   code. Add `rateLimit(allowRequest)` to routes that write.
4. Tests in `test/server.test.ts` (memory stores, and the D1 SQL against SQLite).

The wire format and its validation live in `packages/core/src/telemetry.ts`, shared with
the web app.

## Develop
    pnpm dev            # from the repo root: web on :5173 and the Worker on :8787
    pnpm test           # node --test; D1 SQL runs against node:sqlite

One Worker for every copy of the repo on a computer: if another copy's `pnpm dev` already
runs one on :8787, `pnpm dev` uses it (`scripts/dev.ts`), so all local telemetry lands in that
copy's database. Start that copy first: on Windows, servers that share a port, from before
this, take its connections in the order they started. A Worker of this copy's own: set
`API_PORT` to another port (`API_PORT=8788 pnpm dev`; PowerShell `$env:API_PORT=8788; pnpm
dev`), which the web app's proxy follows.

The web app calls `/api/*`, which Vite proxies to the Worker, so a phone on the LAN works
too. Local data lives in `.wrangler/` (git-ignored).

## Query with DBeaver (or any SQLite tool)
- **Production:** run `pnpm db:pull` (needs `wrangler login`), then open
  `apps/server/data/f-light.sqlite` with DBeaver's SQLite driver. It's a snapshot (D1 can't
  take a direct database connection), so pull again for fresh data. Disconnect DBeaver
  before pulling, or the file can't be replaced. `pnpm db:pull --local` snapshots the dev
  database instead.
- **Local dev data, live:** open
  `apps/server/.wrangler/state/v3/d1/miniflare-D1DatabaseObject/<hash>.sqlite` (the file
  that isn't `metadata.sqlite`). Prefer read-only while `wrangler dev` is running.

The `payload` column is JSON: use `json_extract(payload, '$.name')` and the like.

## Look at the data from the command line
Add `--remote` to query production instead of the local database.

    # Controllers in use: distinct installs per controller
    pnpm exec wrangler d1 execute f-light --local --command "
      SELECT controller_key, COUNT(DISTINCT install_id) AS installs
      FROM events WHERE type = 'controller_seen'
      GROUP BY controller_key ORDER BY installs DESC"

    # Names people give their controllers
    pnpm exec wrangler d1 execute f-light --local --command "
      SELECT controller_key, json_extract(payload, '$.name') AS name, COUNT(*) AS n
      FROM events WHERE type = 'controller_saved' AND name IS NOT NULL
      GROUP BY 1, 2 ORDER BY n DESC"

    # Channel layouts per controller (seed for a controller config database)
    pnpm exec wrangler d1 execute f-light --local --command "
      SELECT controller_key, json_extract(payload, '$.layout') AS layout,
             COUNT(DISTINCT install_id) AS installs
      FROM events WHERE type = 'controller_saved' AND layout IS NOT NULL
      GROUP BY 1, 2 ORDER BY installs DESC"

    # Errors by level and code, newest version first
    pnpm exec wrangler d1 execute f-light --local --command "
      SELECT app_version, level, code, COUNT(DISTINCT install_id) AS installs,
             json_extract(payload, '$.browser') AS browser
      FROM errors GROUP BY 1, 2, 3, 5 ORDER BY app_version DESC, installs DESC"

    # Latest fatal errors with details
    pnpm exec wrangler d1 execute f-light --local --command "
      SELECT received_at, code, message, payload FROM errors
      WHERE level = 'fatal' ORDER BY received_at DESC LIMIT 20"

## Deploy (first time)
    pnpm exec wrangler login
    pnpm exec wrangler d1 create f-light          # put the printed id in wrangler.jsonc
    pnpm exec wrangler d1 migrations apply f-light --remote   # again after adding a migration
    # set ALLOWED_ORIGINS in wrangler.jsonc to the web app's origin(s)
    pnpm exec wrangler deploy

Then build the web app with `VITE_API_URL=https://<worker-url>`. Without it, telemetry
is off.

## Abuse protection
- Payloads are validated, unknown fields dropped, bodies capped at 32 KB.
- Per IP: 30 requests a minute (`ratelimits` in wrangler.jsonc). Per install: 300 events
  in 10 minutes (`RATE` in src/routes/events.ts).
- CORS only stops other websites in a browser, not scripts. Anything shipped to the
  browser can be copied, so treat telemetry as untrusted: count distinct installs, not rows.

## Debugging the client
Open the game with `?debug=1` (e.g. `http://localhost:5173/?debug=1`): every telemetry
event is logged to the browser console with its outcome (queued, skipped, not sent), along
with each batch sent. Batches go out every 5 s instead of 30 s.

## Privacy
No IP address or user agent is stored, and request bodies are not logged (the IP is only
the rate limiter's in-memory key). Error reports carry only a coarse browser summary
(e.g. "Firefox 146 Android") and the WebGL renderer name. Events and errors are deleted after 180 days by the daily cron. Players can turn telemetry off in the menu.
