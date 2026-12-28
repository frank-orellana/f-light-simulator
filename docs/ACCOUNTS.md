# Accounts

> **For agents.** Release criteria and setup for accounts. Code: `apps/server` (see its README),
> web `ui/AccountPanel.vue` and `platform/account.ts`, core `profileMerge.ts`. Order of work:
> "Engineering order"; sync: "Profile sync"; names: "Public names"; under 13: "Players under 13"; codes and
> "Forgot password?": "Emailed codes"; local setup and deployment: "P5 setup". Status: todo/accounts.md; rules: DECISIONS.md, Accounts.

Guests can always fly offline. The following are release criteria.

## Engineering order

1. **Protect identity.** A new provider with a matching email must stop and explain how
   to link. An existing linked provider still signs in. Require an explicit action from
   the same signed-in player through callback completion. Preserve names and progress,
   reject transfers between accounts and keep at least one usable sign-in method.
   Test successful links, collisions, cancellation, expired sessions and account switches.
2. **Separate shared and local settings.** Apply the [profile rules](DECISIONS.md#accounts)
   to storage, sync and migration. Test offline edits and two players sharing one device.
3. **Moderate names.** Normalize confusables, enforce reserved names and profanity rules
   on the server, and test simultaneous claims and both 30-day deadlines.
4. **Complete account lifecycle.** Registration asks no age and no country, first launch
   on Steam included ("Players under 13" has the exception). Test export, deletion, recovery during grace and final purge.
5. **Connect external services.** Verify email delivery and OAuth redirects in staging.
   Test silent Steam sign-in and mobile handoffs. Add Apple before iOS release.

## Owner and business milestones

Frank's checklist: [TODO](todo/accounts.md#account-owner-and-llc). Development proceeds with
local test data. Keep credentials in the relevant secret manager, never in this repository.

## Profile sync

| Data | Scope |
| --- | --- |
| Graphics and last flight selections | Device only |
| Touch sticks and OSD | Phone, tablet, desktop or XR |
| Gamepad calibration | Model, platform, OS, reported transport and input layout |
| Progress, achievements and bests | Account, keeping progress from both sides |
| Telemetry | Opt-out on either side wins |

The client uses headset detection first, then the primary pointer. A coarse touch device
with a short screen side of at least 600 CSS pixels uses tablet layouts. The first client
to sync a legacy cloud layout assigns it to its current form factor. Other forms keep
their local layout until they have a cloud entry. See [Controllers](CONTROLLERS.md) for
browser limits on transport detection.

On sign-out or a switch to another owner, cancel pending sync, remove the old sync
snapshot, clear ghosts and rotate the telemetry identity. Start a clean guest profile
with device settings and the current telemetry preference. A network failure alone
does not sign out a player. Recheck the session on reconnect before syncing.

Run the web sync integration test separately from the workspace checks with
`pnpm --filter @f-light/web exec node --test e2e/profileSync.test.ts`.
It runs the web store against simulated storage and HTTP responses.

## Public names

The web client and identity endpoint use the same validation in `packages/core/src/account.ts`.
The server also checks names during registration. An unsuitable provider or sign-up name
falls back to Pilot. Existing accounts keep their names until edited or reviewed.

For comparisons, normalize Unicode, remove marks and invisible formatting, and fold common
look-alikes and digit substitutions. Check reserved roles and f-light variants, plus English
and Spanish words from [@2toad/profanity](https://github.com/2Toad/Profanity) (MIT).
Check whole words and compact forms to catch punctuation without treating every substring
as a match. These heuristics can miss disguises or reject legitimate names. Review examples
in both languages when changing the lists.

The first handle claim is free. Renaming or clearing it starts a 30-day cooldown for that
player and a simultaneous 30-day hold on the old handle. Clearing cannot reset the timer.
Display names remain editable. Saving the same normalized handle leaves both timers alone.
At exactly 30 days the old handle becomes available to everyone.

Apply `0008_handle_holds.sql` before deploying the Worker. D1 checks both restrictions and
records the old handle in the same update as the unique claim. Expired holds are ignored
immediately and deleted on subsequent renames or clears. Availability checks are advisory.

## Registration and retention

Guests can play without registration. A new account asks for no age and no country (Frank, 2026-12-28):
an emailed code, Google or Steam makes it, and the same form signs in an existing player. Beside it stand links
to the terms and the privacy notice, which say who may have an account.

> Until "No age or country questions" in [todo/accounts.md](todo/accounts.md#no-age-or-country-questions) is done,
> the code still asks both and refuses an account without them. "Emailed codes", "How the session travels" and
> "Local development" below already say how it works after that.

### Players under 13

We do not ask, so we know only when somebody tells us. From then on US law (COPPA) asks for a parent's consent
before we keep anything about that child, or for its deletion. The
[FTC's guidance](https://www.ftc.gov/business-guidance/resources/complying-coppa-frequently-asked-questions) is the source; a reviewer confirms all of this before launch.

| Who tells us | What happens |
| --- | --- |
| The player, with **I'm under 13** under the sign-in form | No account. Guest play stays open, and usage reports go off on that device. The device keeps the answer to itself and shows "You can play as a guest" in place of the form, with a button for when somebody else uses the device |
| A parent, a message or a bug report about an account | We delete that account and its data, or ask the parent for consent once that exists |
| A store or system age signal | None is read. Reading one would count as knowing the age, so it needs its own decision first |

The terms say that players under 13 need a parent's permission. The EU's ages of 13 to 16 are for processing that
rests on consent, and are not a general minimum age for accounts; the reviewer says whether any of ours does.

### Parental consent

Planned, not built: [todo/accounts.md](todo/accounts.md#parental-consent). It takes the place of "no account" in the table's
first row, and lives in three places:

1. **The account panel** (`AccountPanel.vue`): "I'm under 13" asks for a parent's email address and nothing else.
2. **The server**: a table of its own holds the request: the parent's address, a hashed one-use token, the state and the time
   it ends. No account and nothing about the child yet. It mails the parent the notice, and deletes the request when nobody answers.
3. **A web page** on the game's site, opened from that mail, so it serves the website, Windows and Android alike.
   It shows what we keep and why, with Allow and Refuse. Opening the page alone allows nothing, as mail programs open links by themselves.

After Allow the child finishes making the account on their device. A second mail follows after a delay, repeats the notice and
says how to take the consent back, which deletes the account. This is the FTC's "email plus" method, and it is
allowed only while what we know of the child stays with us. So a child's account has no public name, handle, leaderboard entry,
shared track or multiplayer; those need a stronger check of the parent. The notice's contents are listed in the
guidance above. A parent may also ask to see or delete what we keep, at any time.

### Export and deletion

In Settings, a player can download JSON containing public identity, account email,
linked provider identifiers, cloud profile, installation links and any deletion deadline.
Session tokens, passwords, provider secrets and local device settings are excluded.

Scheduling requires a session less than 24 hours old. The default cancellation window is
seven days. Repeating a request does not extend it. Sign-in does not cancel deletion.
Until the deadline, use Settings on any signed-in device to cancel. The daily 03:00 UTC
job deletes due accounts, sessions, provider links, cloud profiles and installation links.
Usage events and errors follow their own 180-day schedule. Sign out to clear local state
on a shared device. Check backups, provider retention and store requirements before launch.

## Emailed codes

A request for a code tells nobody whether an address has an account.

- **Sign-in code**: mailed to any address, with one answer for all: "We sent a 6-digit code to ...". With no account
  yet, the right code makes one, so there is no separate registration.
- **Forgot password?**, under the password field: email, code, new password. It also sets the first password of an
  account made with an email code, Google or Steam, if it has an email address. An address with no account is mailed
  nothing and answered alike: "If your account is registered with us, we will send you a 6-digit code. Check your inbox."
- **No registration with a password alone**: `/v1/auth/sign-up/email` is closed (`disabledPaths`, `auth.ts`), as it
  told whether an address has an account and never checked that the address is the player's.
- **Timing**: the answer does not wait for the mail (the Worker finishes it with `waitUntil`). A mail that fails is
  logged as `code email failed`; the player is not told.
- A reset code asked for an address with no account is stored as one no guess matches, so that wrong tries count
  alike. It lasts ten minutes and the daily job removes it.

Server: `auth.ts` (`sendVerificationOTP`, `unmatchedCodes`). Tests: `apps/server/test/codePrivacy.test.ts`.

## How the session travels

- **The website**: better-auth's HTTP-only cookie, which no script can read, so the web app and the API share a site.
- **The Android and desktop apps**: their pages are `https://localhost` (`http://localhost` in Android's dev app) and
  `flight://game`, another site than any API, whose cookies they never send. The server answers a sign-in there with a signed token in the `set-auth-token` header
  (better-auth's `bearer` plugin), and the app sends it as `Authorization: Bearer`.
- **Only an app's origin gets either.** `APP_ORIGINS` lists them (`app.ts`, `appOrigins`): there cookies are neither taken nor
  allowed. A web origin gets no token and may not read that header (`apps/server/test/appSignIn.test.ts`).
- **In the game**, whatever needs the session asks through `apiSession` (`apps/web/src/platform/apiSession.ts`). An app
  only brings a `TokenStore` (`sessionFetch.ts`): Android's is `SessionPlugin.java`, a file outside backups, encrypted with a
  key of the Android Keystore; the desktop's is `session.bin` in its profile (`apps/desktop/signIn.ts`), encrypted by
  Electron's `safeStorage`, and not kept at all where the system cannot encrypt. iOS (Keychain) has none yet.
- **It ends** by signing out, which ends the session on the server and then removes the token, or when the server no longer knows
  it at the next start: the player is a guest and keeps the progress on the device. Offline, the token stays.
- The token never goes in a log, a report or an address. Capacitor's own log is off for this (`capacitor.config.ts`): it
  writes down what every plugin is given.

### Through the system's browser

Google refuses embedded pages, so an installed app signs in with Google or Steam in the system's browser. The browser only
proves who somebody is there; the session is made when the app swaps the answer, so the browser is never signed in to the game.
Server: `appSignInPlugin.ts`. App: `platform/signInFlow.ts` (the rules), `appSignIn.ts`. Shared: core `appSignIn.ts`.

1. The app makes a random verifier and state, keeps them for ten minutes (a restart does not lose them) and opens
   `GET /v1/auth/app/start` with the provider, its own id, the verifier's SHA-256 and the state.
2. After Google or Steam, the server makes a code, kept hashed, for one use within two minutes, and sends the browser to
   `<app id>://sign-in?code&state`. The id is one of core's `APP_IDS`, one for each app and variant; no request can name another address.
3. The app ignores an address whose state it did not make, and posts code and verifier to `/v1/auth/app/session`: from an app's origin only,
   and answered as the email sign-in is, with the token in the header.

- **A new player** gets their account in step 3, as on the web.
- **Linking** happens in step 3 too: the app sends its own session with the code, and only if the same player is still signed in.
  So nobody's link can attach an account or sign a player in to another's. An account is never linked by its email address alone.
- **Cancelled, too late, or an earlier press's answer**: the panel says so, and the player can press again. The newest press counts.
- **Windows** opens the app by its scheme, which the app registers for this Windows user each time the player presses. The
  uninstaller removes it; the portable app leaves that registry key behind when its file is deleted. A second copy hands its address to the running one and closes.
- **Still open**: another program on the device can claim the same scheme. It cannot use a code without the verifier, but it could
  run a sign-in of its own under the game's name. Android App Links would close that (todo/accounts.md).

Tests: `apps/server/test/appBrowserSignIn.test.ts`, `apps/web/test/signInFlow.test.ts`.

## P5 setup

### Local development

Needs no hosted infrastructure or provider account. Run `pnpm dev` from the repo root and open
the URL Vite prints (normally `http://localhost:5173`); use that same host throughout. The Worker applies migrations to local D1. The web app uses
`VITE_API_URL=/api` in development and Vite forwards provider callbacks under `/v1/auth/`.

1. Open Settings > Account. Use a test address such as `pilot@example.com`: a new one makes an account.
2. Send a code. Find the six digits in the Worker terminal on the `[f-light dev email]`
   line. Nothing goes to that inbox. Keep the terminal output private. A password
   reset for an address that has no account prints no code.
3. Verify the code, set an optional password, sign out and try both login methods.
   For recovery, choose password sign-in and "Forgot password?". Check profile sync,
   JSON export and scheduling and cancelling deletion on the test account.
4. If another checkout owns port 8787, its terminal and database are in use. To isolate
   this checkout in PowerShell, set `$env:API_PORT = '8788'` before running `pnpm dev`.
   Restart the Worker after migrations, server edits or changes to local secrets.

Google is optional. In Google Cloud, configure the consent screen and test users,
create a Web application OAuth client, and register the exact redirect
`http://localhost:5173/v1/auth/callback/google` (and `http://localhost:5173/v1/auth/app/callback/google` for the
installed apps). Put the client ID, secret and
`AUTH_BASE_URL=http://localhost:5173` in the ignored
[server configuration](../apps/server/README.md#local-setup-and-secrets) file
`apps/server/.dev.vars`. Use the actual Vite port in both places if it changes.
The base URL is an origin without the dev proxy prefix. Never share secret values in chat.

### Connection map

Track completion in [Frank's checklist](todo/accounts.md#p5-setup-for-frank). Replace `yourdomain` with
the registered domain. Keep each web/API pair on the same site for session cookies
(the apps need none: [How the session travels](#how-the-session-travels)).

| Setting | Staging | Production |
| --- | --- | --- |
| Worker name | f-light-server-staging | f-light-server-production |
| D1 database bound as DB | f-light-staging | f-light-production |
| Worker ALLOWED_ORIGINS | https://staging.yourdomain | https://play.yourdomain |
| Worker APP_ORIGINS | https://localhost,flight://game | https://localhost,flight://game |
| Worker AUTH_BASE_URL and web build VITE_API_URL | https://api-staging.yourdomain | https://api.yourdomain |
| Google authorized redirect URI, website | https://api-staging.yourdomain/v1/auth/callback/google | https://api.yourdomain/v1/auth/callback/google |
| Google authorized redirect URI, installed apps | https://api-staging.yourdomain/v1/auth/app/callback/google | https://api.yourdomain/v1/auth/app/callback/google |

In [wrangler.jsonc](../apps/server/wrangler.jsonc), edit only the target's `env` block.
Each D1 ID goes in `d1_databases[0].database_id`. Put origins, `EMAIL_PROVIDER`,
`EMAIL_FROM` and optional `GOOGLE_CLIENT_ID` in that environment's `vars`.
Put `AUTH_SECRET`, `EMAIL_API_KEY` and optional `GOOGLE_CLIENT_SECRET` in Worker secrets.
Use a password manager to generate a different random 64-character auth secret for each
environment. No provider issues this value. Only the public API origin goes into Vite.

After each Worker deployment, attach the API hostname to that Worker using
[Custom Domains](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/).
For the web host, one option is two [Cloudflare Pages projects](https://developers.cloudflare.com/pages/get-started/direct-upload/).
Upload the matching build output to each project and add its web hostname under Custom domains.
Check the project's asset limits before choosing this host. The Worker deploy command
does not publish the game.

### Staging first

Frank can reuse his Cloudflare account. Choose HTTPS web and API hosts under the same
registered domain, such as `staging.yourdomain` and `api-staging.yourdomain`. Configure
the web host and Worker custom domain separately. The repo does not provision DNS.
Keep staging restricted to testers and use synthetic profiles.

1. From `apps/server`, run `pnpm exec wrangler login` and verify the selected account
   with `pnpm exec wrangler whoami`. Create `f-light-staging` with
   `pnpm exec wrangler d1 create f-light-staging --env staging --no-update-config` or use the dashboard.
2. In [wrangler.jsonc](../apps/server/wrangler.jsonc) replace the staging database ID.
   Set `ALLOWED_ORIGINS` to the web origin and `AUTH_BASE_URL` to the API origin, without
   trailing slashes or paths. The named environments use separate bindings and rate limits.
3. Choose [Resend](https://resend.com/docs/api-reference/emails/send-email) or
   [Postmark](https://postmarkapp.com/developer/api/email-api). Verify a sending subdomain
   such as `mail.yourdomain` with the provider's SPF and DKIM records. Start DMARC at
   `p=none`, confirm alignment and review reports before moving to quarantine. Leave
   unrelated domain mail records alone. Add `EMAIL_PROVIDER` (`resend` or `postmark`)
   and `EMAIL_FROM` (a verified mailbox) to staging vars. Use a [sending-only Resend key](https://resend.com/docs/dashboard/api-keys/introduction)
   or Postmark server token for `EMAIL_API_KEY`.
4. For Google, create a staging web client. Register the exact API origin followed by
   `/v1/auth/callback/google`. Set `GOOGLE_CLIENT_ID` in the staging vars. Keep secrets
   separate from the web build. Google and Steam can wait while testing email.
5. Apply migrations and deploy the initially unconfigured Worker. Authentication stays
   disabled until `AUTH_SECRET` is present. Set provider secrets only for enabled providers.
   Enter a unique cryptographically random auth secret of at least 32 characters last.

   ```sh
   pnpm exec wrangler d1 migrations apply f-light-staging --env staging --remote
   pnpm exec wrangler deploy --env staging --dry-run
   pnpm exec wrangler deploy --env staging
   pnpm exec wrangler secret put EMAIL_API_KEY --env staging
   pnpm exec wrangler secret put GOOGLE_CLIENT_SECRET --env staging
   pnpm exec wrangler secret put AUTH_SECRET --env staging
   ```

6. Set `VITE_API_URL` to the staging API origin in the web build environment and run
   `pnpm --filter @f-light/web build` from the root. Serve `apps/web/dist` on the web
   host. Confirm `/v1/health` and `/v1/auth/providers` on the API. Check both languages,
   mailbox delivery, password reset, OAuth sign-in and linking, sign-out on a shared
   device, profile sync, export, cancellation and final purge via the scheduled job.

### Production and native stores

After staging and the privacy review, repeat with `--env production`, database
`f-light-production`, live hostnames, a separate web build and fresh secrets. Do not
reuse staging sessions or data. See [Worker environments](https://developers.cloudflare.com/workers/wrangler/environments/)
and [Google redirects](https://developers.google.com/identity/protocols/oauth2/web-server).

From `apps/server`, create the production D1 database once. Copy its ID into the production
block and fill in the live values from the [connection map](#connection-map) before continuing.
Omit the Google secret if Google is disabled. Check the target with `pnpm exec wrangler whoami` first.

```sh
pnpm exec wrangler d1 create f-light-production --env production --no-update-config
# Stop here to enter the new database ID and production variables.
pnpm exec wrangler d1 migrations apply f-light-production --env production --remote
pnpm exec wrangler deploy --env production --dry-run
pnpm exec wrangler deploy --env production
pnpm exec wrangler secret put EMAIL_API_KEY --env production
pnpm exec wrangler secret put GOOGLE_CLIENT_SECRET --env production
pnpm exec wrangler secret put AUTH_SECRET --env production
```

Build from the repository root in PowerShell. Use the staging origin for staging.
Publish `apps/web/dist` to the matching web project before building another target.

```powershell
$env:VITE_API_URL = 'https://api.yourdomain'
pnpm --filter @f-light/web build
Remove-Item Env:VITE_API_URL
```

Check the [Google production requirements](https://developers.google.com/identity/protocols/oauth2/production-readiness/policy-compliance)
before enabling the live client. Verify the deployed game calls the live API in the browser
Network panel and confirm the test account does not appear in staging.

For Steam desktop, obtain a Steamworks app ID and Web API key, then test the native ticket
bridge. Put `STEAM_APP_ID` in Worker vars and `STEAM_WEB_API_KEY` in Worker secrets for
the matching environment. For mobile, register app IDs, configure verified return links and secure storage,
and add Sign in with Apple before iOS.
