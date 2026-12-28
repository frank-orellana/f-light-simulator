# f-light server

Cloudflare Worker + D1: anonymous usage telemetry and client error reports (`POST /v1/events`,
`GET /v1/health`, browser crash reports at `POST /v1/reports`), the controller database
(`/v1/controllers`), optional player accounts and profile sync (`/v1/auth/*`, `/v1/profile`,
`/v1/account/*`) and the world's airports (`GET /v1/places`). Error reports (`type: 'error'`) go to
the `errors` table, everything else to `events`.

Events of a type the server does not know yet (from a newer client) are skipped, not the
whole batch: the rest are stored, and the skipped ones counted per type in `skipped_events`.
`GET /v1/controllers/reports/skipped` lists them (owner only): a type there means the server needs updating.

## Layout (kept portable)
- `src/app.ts`: builds the Hono app: CORS, JSON 404 and 500, and mounts each router under
  `/v1`. Runs on Workers today and on Node unchanged.
- `src/routes/`: one router per area of the API, e.g. `events.ts` (telemetry). Each takes
  `AppDeps` (stores, clock, rate limiter) and nothing platform-specific.
- `src/http.ts`: shared by routes: `apiError`, `rateLimit`, `readJson`.
- `src/stores/`: storage interfaces, gathered in `Stores`, plus in-memory versions for tests.
- `src/d1/`: the D1 versions of the stores. With `src/index.ts`, the only code that knows
  Cloudflare. On Node, `node/sqliteD1.ts` puts Node's SQLite behind the same stores.
- `src/index.ts`: the Workers entry point (bindings, daily cleanup cron).
- `node/`: the entry point for plain Node, with a SQLite file (below).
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

## Controller database
Known controllers, their inputs, layouts, mappings per browser and known issues
([docs/CONTROLLER_DB.md](../../docs/CONTROLLER_DB.md)). One row per record in
`controller_records`, checked by `packages/core/src/controllers/` before it is written.

| Route | Who | What |
| --- | --- | --- |
| `GET /v1/controllers/shipped` | anyone | what the owner shipped (what `pnpm controllers:export` writes into core) |
| `GET /v1/controllers/images/:model` | anyone | a model's reference image |
| `GET /v1/controllers` | admin token | the whole database |
| `GET /v1/controllers/seen` | admin token | controllers players connected (from telemetry), by key, with install counts, saved setups and the model each matches |
| `POST /v1/controllers/seed` | admin token | adds the looked-up seed; never replaces what the owner edited, tested or shipped |
| `PUT /v1/controllers/records/:kind` | admin token | adds or replaces a model, input, layout, mapping or issue (the id is in the body) |
| `DELETE /v1/controllers/records/:kind?id=` | admin token | removes it and what hangs on it |
| `GET /v1/controllers/checks` | admin token | what the owner checked on real hardware, their answers and which controllers they have (core `controllers/checks.ts`; docs/CONTROLLER_DB.md, "To check") |
| `PUT`, `DELETE /v1/controllers/checks/:kind` | admin token | adds, replaces or removes (`?id=`) a `check`, `answer` or `owned` record; never part of the database, the seed or what ships |
| `PUT`, `DELETE /v1/controllers/images/:model` | admin token | the image: webp, jpeg or png, at most 512 KB |

"Admin token" is a request with `Authorization: Bearer <ADMIN_TOKEN>`, on every server. `pnpm dev`
starts wrangler with `DEV_WRITES=1` (dev sign-in) and a new random `ADMIN_TOKEN` each time, kept in
`~/.f-light/dev-admin-token` (`scripts/devAdminToken.ts`): the controllers app's dev server adds it to
the calls it passes on, and `pnpm bug-reports` and `pnpm accounts` read it, so a device on the Wi-Fi cannot change the
database by reaching the server's address. On a deployed server set the token with
`wrangler secret put ADMIN_TOKEN` (none is set, so nobody can).

## Bug reports
Sent from inside the game (docs/ARCHITECTURE.md, Bug reports). A row each in `bug_reports`; their files (picture, logs, flights) are
private, by the report's number: a bucket on Cloudflare (`BUGS`, `r2PrivateFiles`), the folder `DATA_DIR/bugs` on the Node server.

| Route | Who | What |
| --- | --- | --- |
| `POST /v1/bugs` | anyone | a multipart form: `report` (JSON, core `bugReport.ts`, with `contact: true` if the player ticked "Contact me") and its files. 201; 200 if that number is kept already |
| `GET /v1/bugs?status=open` | admin token | the newest 200 |
| `GET /v1/bugs/:id`, `/:id/:file` | admin token | one report, one of its files |
| `PATCH`, `DELETE /v1/bugs/:id` | admin token | `{ status: open or done, note }`; deletes it with its files |

- `pnpm bug-reports` reads them. Another server than this computer's: `~/.f-light/bug-servers.json`, with its address and `ADMIN_TOKEN`.
- Limits: 10 MB a report (held in memory), 5 a minute per IP (`BUG_RATE_LIMITER`), 500 a day from everyone. Deleted after 180 days.
- Anyone can send them; reading them takes the admin token.
- With `contact: true` the row keeps the session's account (`user_id`), never one that the report names; without a session it is kept without
  one. Without `contact` the session is not looked up. The owner's routes give `contact: { email }` with the address of the moment, null for a
  Steam player without one. Deleting the account empties `user_id`.
- A deployed Worker needs its bucket first: `wrangler r2 bucket create f-light-bugs-staging`.

## Place search
`GET /v1/places?q=boston logan` answers with the 15 best places, enough to show them. `GET /v1/places/airport/kbos` has all of one
(`BasicAirportSpec`), to fly there. Players never get the list (Frank, 2026-12-25). In order: that code (ICAO, IATA or local); every
word in the name or city, larger airports first; codes that start so. `503 no_places`: none loaded. Airports only so far.

- Two files (`src/stores/places.ts`): an index with a line per place, held in memory and searched there, and the details, of which only the
  bytes of one place are read. `current.json` names those that count; the API looks for new ones every 5 minutes.
- They are in a bucket of their own (`PLACES`; `src/d1/r2Files.ts`), as only the API may read them. The Node server reads
  them from a folder (`node/folderFiles.ts`); another home needs another `Files`.
- Geodata makes the list (`src/airportList.ts` there). `pnpm places:load` puts it in when it changed; `pnpm dev` does so
  before it starts the API, with Geodata running. `--env staging` or `production` loads a deployed one: first
  `wrangler r2 bucket create f-light-places-staging`, and again whenever the airports change.
- 60 requests a minute per IP (`SEARCH_RATE_LIMITER`); browsers keep an answer for a day.

## On a server of our own
The same API as a plain Node program with a SQLite file, to test with a real web server (Frank, 2026-12-26: for tests; where players' API
will run is not decided). `pnpm --filter @f-light/server node:build` makes `dist-node/`: one file and the migrations, for a machine with
Node 24 and nothing else. `node server.mjs` applies the migrations it lacks and listens on 127.0.0.1 only, so a tunnel or proxy
goes in front (it must set `cf-connecting-ip`, by which requests are limited).

- `PORT` (8787), `DATA_DIR` (`./data`: `f-light.sqlite`, `places/`, `bugs/`), `ALLOWED_ORIGINS` (comma-separated), `ADMIN_TOKEN`,
  `APP_ORIGINS` (`https://localhost,flight://game`: the installed Android and desktop apps).
- Sign-in is off (`/v1/auth` answers 503) until both `AUTH_SECRET` (32+ random characters, e.g. `openssl rand -base64 48`) and
  `AUTH_BASE_URL` (the server's own public address, no path) are set. Email codes also need `EMAIL_PROVIDER` (`resend` or `postmark`), `EMAIL_FROM`
  and `EMAIL_API_KEY`; Google needs `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, and its tokens are never stored; Steam needs nothing more, and shows the player's Steam name
  with `STEAM_WEB_API_KEY` (src/authConfig.ts). A new `AUTH_SECRET` signs everybody out.
- `pnpm api-test:deploy` puts it on our test server, an Ubuntu machine, and sets that up the first time (`node/setup.sh`: Node, a
  systemd service `f-light-api` that may write only its data). `--fresh` starts with an empty database and no bug reports, `--places` brings the airports.
  `ADMIN_TOKEN` and the sign-in settings go in `/etc/f-light-api.env` there (`NAME=value` lines, readable by root only; then
  `sudo systemctl restart f-light-api`), and stay from one deploy to the next.
  Which machine and SSH key: `~/.f-light/test-server.json` (`host`, `key`, `origins`), never in the repo.
- Its address is `https://api-test.frank-orellana.com`, by a Cloudflare Tunnel (`f-light-api-test`): the service `cloudflared` there, with
  `/etc/cloudflared/config.yml`, so no port is open but SSH. A new machine: install `cloudflared`, `cloudflared tunnel login` (Frank
  approves it), `tunnel create`, `tunnel route dns`, that file, `service install`; then delete `~/.cloudflared/cert.pem`, which may change the domain.
- Its sign-in is not switched on yet (docs/todo/accounts.md). About 145 MB of memory with the world's airports in it.

## Accounts and profile sync
Powered by `better-auth/minimal` behind the portable `AuthStore` (`src/stores/auth.ts`,
`src/d1/authStore.ts`, migrations `0005_auth.sql`, `0007_handles.sql`, `0008_handle_holds.sql`, `0009_account_deletion.sql` and `0012_code_requests.sql`) and `ProfileStore`
(`src/stores/profiles.ts`, `src/d1/profileStore.ts`, migration `0006_profiles.sql`). The game
stays playable without an account.

| Route | Who | What |
| --- | --- | --- |
| `GET /v1/auth/providers` | anyone | Reports which sign-in methods are enabled (`emailOtp`, `emailPassword`, `google`, `steam`) |
| `ALL /v1/auth/*` | anyone | Better Auth endpoints (`get-session`, `sign-out`, email OTP `/email-otp/send-verification-otp` + `/sign-in/email-otp`, password `/sign-in/email` + `/change-password`, reset `/email-otp/request-password-reset` + `/email-otp/reset-password`, `list-accounts`, `unlink-account`, Google OAuth `/sign-in/social` + `/callback/google`) |
| `GET /v1/auth/steam/start` | anyone | Starts Steam OpenID 2.0 web sign-in (add `?link=1` while signed in to explicitly link Steam) |
| `GET /v1/auth/steam/callback` | Steam | Verifies OpenID 2.0 via `check_authentication`, fetches Steam persona/avatar, sets session cookie |
| `POST /v1/auth/steam/ticket` | Steam desktop | Verifies a Steamworks `GetAuthTicketForWebApi` hex ticket via `AuthenticateUserTicket`, sets session cookie |
| `GET /v1/auth/app/start` | an app, in the system's browser | Google or Steam for an installed app (`provider`, `app` from the list in `packages/core/src/appSignIn.ts`, `challenge`, `state`; docs/ACCOUNTS.md, Through the system's browser) |
| `GET /v1/auth/app/callback/google`, `/steam` | Google, Steam | Sends the browser back to the app with a single-use code. The browser gets no session |
| `POST /v1/auth/app/session` | an app's origin | Swaps `code` and `verifier` for a session (`set-auth-token`), or with `link` (the signed-in player's id) links the account to that player |
| `GET /v1/account/handle-available` | anyone | Validates a `@handle` and checks whether it is available |
| `PATCH /v1/account/identity` | signed in | Updates free `displayName` and/or unique `@handle` |
| `POST /v1/account/password` | signed in | Optionally sets an initial password on an email-OTP / Google / Steam account |
| `GET`, `PUT /v1/profile` | signed in | Reads or saves the player's normalized `CloudProfile` (optional `owner` query must match the session, `version`, `updatedAt`, optional `expectedUpdatedAt` returning `409 conflict` with server `current`) |
| `GET /v1/account/deletion` | signed in | Cancellation deadline as UTC milliseconds or null |
| `POST /v1/account/deletion` | signed in | JSON with current userId and action schedule or cancel. Requires a trusted Origin. Scheduling requires a session under 24 hours old. |
| `GET /v1/account/export` | signed in | Exports the player's account, linked providers (no tokens/secrets), and profile as JSON |
| `POST /v1/accounts/find`, `/delete` | admin token | `{ account }`, an email address or handle: shows that account, or deletes it at once with all that belongs to it (`pnpm accounts`). 404 `no_account`. In the body, as addresses get logged |

A code request answers alike with and without an account, and does not wait for the mail; a mail that fails is logged
as `code email failed`. One address gets 5 codes an hour and 10 a day at most (docs/ACCOUNTS.md, Emailed codes).

### Local setup and secrets
In dev (`pnpm dev`, `DEV_WRITES=1`), auth runs automatically with a local-dev-only fallback
secret so `/v1/auth/*` works out of the box (Vite proxies `/api/v1/auth/*` → `/v1/auth/*`).
For local provider tests, set only the values you need in `apps/server/.dev.vars` (git-ignored).

    AUTH_SECRET=<32+ random characters>
    AUTH_BASE_URL=http://localhost:5173
    GOOGLE_CLIENT_ID=<google-oauth-client-id>
    GOOGLE_CLIENT_SECRET=<google-oauth-client-secret>
    STEAM_WEB_API_KEY=<steam-web-api-key>
    STEAM_APP_ID=<steam-app-id>

On a deployed Worker, set secrets with `wrangler secret put <NAME>` (`AUTH_SECRET`,
`GOOGLE_CLIENT_SECRET`, `STEAM_WEB_API_KEY`) and public vars (`AUTH_BASE_URL`,
`GOOGLE_CLIENT_ID`, `STEAM_APP_ID`) in `wrangler.jsonc`. Without `AUTH_SECRET` in
production, `/v1/auth/*` returns `503 { "error": "auth_not_configured" }` while telemetry
and controller routes continue normally.

For automated testing, `pnpm --filter @f-light/server test` runs all auth, Steam, and profile
sync flows against both in-memory stores and real SQLite (`node:sqlite`) with migrations applied
(`test/authStore.test.ts`, `test/auth.test.ts`, `test/steam.test.ts`, `test/profile.test.ts`).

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
`pnpm stats` sums it up: frame rates by device, errors, controllers and use (`--remote` for
production, `--days 7`). For the rest, query it; add `--remote` here too for production.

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

## Deploy

Use the [P5 checklist](../../docs/ACCOUNTS.md#p5-setup). The unnamed Wrangler target is
for local development. Always specify `--env staging` or `--env production` for remote
operations. The two named targets contain placeholders until their D1 IDs and origins
are set. Scope every secret to its target. Never enable `DEV_WRITES` remotely: the Worker
honours it only for requests to a local host (this PC, a private address, a bare machine name;
`isLocalHost` in `src/http.ts`), so a deployed one with it set keeps writes and auth closed.

The local sender prints codes to the terminal by default. For live delivery, set
`EMAIL_PROVIDER` to `resend` or `postmark`, `EMAIL_FROM` to a verified sender address and
`EMAIL_API_KEY` to the provider secret. Missing or incomplete remote configuration leaves
email codes disabled. No provider credentials belong in Vite.

## Abuse protection
- Payloads are validated, unknown fields dropped, telemetry bodies capped at 32 KB, profiles at 128 KB.
- Per IP: 30 requests a minute (`RATE_LIMITER`) for telemetry/profiles, 15 requests a minute
  (`AUTH_RATE_LIMITER`) for auth writes and Steam OpenID routes (`ratelimits` in wrangler.jsonc).
  Per install: 300 events in 10 minutes (`RATE` in src/routes/events.ts).
- CORS only stops other websites in a browser, not scripts. Anything shipped to the
  browser can be copied, so treat telemetry as untrusted: count distinct installs, not rows.

## Debugging the client
Open the game with `?debug=1` (e.g. `http://localhost:5173/?debug=1`): every telemetry
event is logged to the browser console with its outcome (queued, skipped, not sent), along
with each batch sent. Batches go out every 5 s instead of 30 s.

## Privacy
No IP address or user agent is stored: telemetry never records them, and auth strips both
`ipAddress` and `userAgent` to `NULL` before any session row reaches the database (the IP is
only the rate limiter's in-memory key). Request bodies are not logged. Error reports carry
only a coarse browser summary (e.g. "Firefox 146 Android") and the WebGL renderer name.
Events and errors are deleted after 180 days by the daily cron. Players can turn telemetry
off in the menu, export their account data (`GET /v1/account/export`), or delete their account
through `POST /v1/account/deletion`. Apply migration 0009 before updating the Worker.
The daily scheduled job purges due users and cascades to sessions, linked accounts
and cloud profiles. See [account lifecycle](../../docs/ACCOUNTS.md#registration-and-retention).
