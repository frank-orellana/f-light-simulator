# To do: Accounts

Part of the to-do list: legend and the other areas in [TODO.md](../TODO.md). Decisions to keep to: [DECISIONS.md](../DECISIONS.md), section Accounts. Finished items go to [DONE.md](../others/DONE.md).

Follow [Accounts](../ACCOUNTS.md) in order. P1 identity protection, P2 profile sync and
shared devices, P3 moderation, P4 lifecycle and privacy, P5 external integrations.

## Account owner and LLC

- [ ] Frank, now:
      - [ ] Check brand and domain availability.
      - [ ] Choose the sender domain.
      - [ ] Confirm Cloudflare usage and access.
      - [ ] Keep receipts, licenses and ownership records.
- [ ] Frank, before public registration:
      - [ ] Arrange market and store privacy review.
      - [ ] Approve the grace period.
      - [ ] Approve the privacy notice and terms.
- [ ] Frank, before public beta, contracts or sales:
      - [ ] Review liability, state costs and taxes with local advisers.
      - [ ] Decide whether and when to form an LLC.
- [ ] If forming an LLC:
      - [ ] Register it.
      - [ ] Arrange tax IDs as applicable.
      - [ ] Open business banking.
      - [ ] Document IP ownership.
      - [ ] Calendar filing and tax deadlines.
- [ ] Before store enrollment:
      - [ ] Confirm the publisher and payee.
      - [ ] Prepare entity verification and tax details.
      - [ ] Put domain, billing and service access under the chosen owner.

## Terms and privacy pages

Drafts since 2026-12-28: [terms](../legal/TERMS.md), [privacy notice](../legal/PRIVACY.md), and
[what is open](../legal/README.md). In this order:

- [ ] Frank: fill in the blanks and answer the open points, then have a lawyer read both.
- [ ] Before they are published, the code does what the privacy notice says ([list](../legal/README.md#ahead-of-the-code)).
- [ ] Decide and build how players are told of a change that matters to them. The game has nothing for it yet.
- [ ] PC agent: show both as pages in the game, readable with a controller and on a phone, also without an account and offline.
- [ ] PC agent: links to them beside the sign-in form, in Settings (Privacy) and in the emails with codes.
- [ ] The Spanish version of both, once the English text is final. Say in both which language counts.
- [ ] Their public web addresses: Google's consent screen and the stores ask for them.
- [ ] Whoever changes what the game or the server keeps or sends changes the privacy notice in the same commit.

## P5 setup for Frank

[Local testing](../ACCOUNTS.md#local-development) works without external accounts. For an
email-only staging test, start with Cloudflare and **one** mail provider. Google is optional.

### Accounts to set up

- [ ] **Cloudflare** — reuse your existing account:
      - [ ] Choose the game domain and confirm DNS access.
      - [ ] Reserve separate web and API hostnames for staging and production.
- [ ] **Mail** ([Sender setup and DNS](../ACCOUNTS.md#staging-first)):
      - [ ] Sign up for [Resend](https://resend.com/) (recommended) or
        [Postmark](https://postmarkapp.com/).
      - [ ] Add the sending subdomain.
      - [ ] Copy the provider's DNS records into Cloudflare and verify the domain.
      - [ ] Create a staging sending key.
- [ ] **Google sign-in**, in [Google Cloud](https://console.cloud.google.com/)
      ([Redirects and keys](../ACCOUNTS.md#connection-map)):
      - [ ] Create a testing project.
      - [ ] Configure branding, audience and test users.
      - [ ] Create a Web application OAuth client for each test environment.
- [ ] **Later, for native stores** ([Native handoff](../ACCOUNTS.md#production-and-native-stores)):
      - [ ] Enroll in Steamworks for the desktop app and ticket key.
      - [ ] Enroll in Apple Developer for iOS and Sign in with Apple.
      - [ ] Enroll in Google Play Console for Android publishing and achievements.

### Connect staging

- [ ] [Create f-light-staging and configure the Worker](../ACCOUNTS.md#staging-first).
      Replace staging D1 and origin placeholders in [wrangler.jsonc](../../apps/server/wrangler.jsonc).
- [ ] Apply remote staging migrations.
- [ ] Deploy the staging Worker and bind its API hostname.
- [ ] Enter staging-only secrets. Generate AUTH_SECRET even for email-only testing.
- [ ] Build and host the staging web app with its own VITE_API_URL.
- [ ] Bind the staging web hostname.
- [ ] Verify on staging, with test accounts:
      - [ ] Health and provider flags.
      - [ ] Real inbox delivery and recovery.
      - [ ] Linking, sync and deletion.
      - [ ] Production data is untouched.

### Connect production

- [ ] Complete [launch review](#account-owner-and-llc).
- [ ] Confirm the live sender and issue a new mail key.
- [ ] For Google: create a production project and web client, configure the live callback,
      and complete consent-screen publication and any required verification.
- [ ] [Provision and deploy production](../ACCOUNTS.md#production-and-native-stores) with
      f-light-production, new secrets and live origins. Check the target before migrations.
- [ ] Publish the separate production web build.
- [ ] Verify live login and recovery with a controlled account.
- [ ] Confirm sync isolation.
- [ ] Check the scheduled cleanup job.

## No age or country questions
Decided by Frank on 2026-12-28 (DECISIONS.md). How it ends up: [Registration and retention](../ACCOUNTS.md#registration-and-retention).
- [ ] Server: a new account needs no check.
      - [ ] `apps/server/src/auth.ts`: take out the `registration` plugin (`/eligibility`), `REGISTRATION_COOKIE`, `passedCheck`, the
        `ELIGIBILITY_REQUIRED` refusal and the clearing of its cookie. Keep the rest of the `user.create` hook (public names) and
        the session hook (no IP address, no user agent).
      - [ ] A sign-in code is mailed to any address. A reset code still goes only to an account, with the same answer.
        `unmatchedCodes` stays for resets.
      - [ ] `app.ts` and `appSignInPlugin.ts`: `X-Registration-Proof` and `proof`. `steamPlugin.ts`: the
        `eligibility_required` way back. The `/eligibility` row in the server README.
- [ ] Core: delete `eligibility.ts` and its test.
- [ ] Web: one form for new and existing players.
      - [ ] `AccountPanel.vue`: take out the country and age fields and the "Sign in" or "Create an account" choice before the form.
      - [ ] `platform/account.ts`, `appSignIn.ts`, `signInFlow.ts` and core `appSignIn.ts`: `checkEligibility`, `registrationOpen` and the proof.
      - [ ] Texts in `en` and `es`: remove those nothing uses any more, and stop saying "within 15 minutes".
      - [ ] **I'm under 13** under the form, as in [Players under 13](../ACCOUNTS.md#players-under-13). The answer stays on the
        device, is not synced or sent, and survives a restart. Usage reports go off with it.
      - [ ] Links to the terms and the privacy notice beside the form, once those pages exist (below).
- [ ] Tests: a new address registers by code; a first Google and Steam sign-in makes an account, on the web and in an app; a
      reset does not tell whether an address has an account; "I'm under 13" makes no account and turns usage reports off. The helper
      `apps/server/test/eligibility.ts` becomes a plain "register a player".
- [ ] Take the "Until ..." note out of ACCOUNTS.md, Registration and retention.
- [ ] Before the beta: limit the codes mailed to one address, as anybody can now have one sent to any address. The per-IP
      limit alone does not protect the mail service's daily allowance. Being limited must not tell whether the address has an account.
- [ ] Before the beta: a way for Frank to delete an account by its email address or handle, for when a parent or a message says that the
      player is under 13. Check first whether what exists can do it.

## Parental consent
After the launch, and only if enough families ask. Until then players under 13 are guests. Why and how:
[Parental consent](../ACCOUNTS.md#parental-consent).
- [ ] Look at Kids Web Services first: is it still free, does it work for a website and for the Windows and Android apps, in which
      countries, what does it keep about the parent and the child, and does it need a company? Its own pages could not be
      opened on 2026-12-28; only Epic's undated announcement says that it is free for all developers.
- [ ] A reviewer's yes, a written security program and a retention policy for children's data.
- [ ] Then plan the panel, the server and the limits of a child's account.

## Accounts
Decided: email, Google and Steam sign-in (DECISIONS.md). Server rule: only
`apps/server/src/index.ts` and `src/d1/` use Cloudflare APIs, plain SQL in `migrations/`, and
never store IP addresses. The game stays playable without an account.
- [P] Email sign-in (decided: one-time code first, optional password; email delivery service still
      open in DECISIONS.md):
      - [ ] Configure mail.<domain> with SPF, DKIM and DMARC (p=none, then quarantine after
        checking alignment reports).
      - [ ] Test code delivery and resets through the chosen service.
      - [ ] An on-screen keyboard for controller-only text entry in the sign-in form (the form
        itself is in DONE.md).
- [P] Google sign-in (OAuth; server provider config wired in `src/auth.ts` and web button wired in
      `AccountPanel.vue`):
      - [ ] A Google Cloud project with an OAuth client and consent screen (Frank's Google
        account).
      - [ ] Register Google redirects (`/v1/auth/callback/google`):
            - [ ] Dev (`http://localhost:5173/v1/auth/callback/google`).
            - [ ] Staging web.
            - [ ] Production web.
- [P] Steam sign-in in the Steam desktop build (Electron):
      - [ ] Get a session ticket from Steamworks (`GetAuthTicketForWebApi`) through the
        Steamworks binding, made for `STEAM_TICKET_IDENTITY` (core `gameAccount.ts`) and sent with it as
        `identity`: the server refuses a ticket without it (since 2026-12-27).
      - [ ] Sign in silently via the session ticket.
      - [ ] Offer email or Google linking in Settings only.
- [P] Google and Steam in the installed apps (built: ACCOUNTS.md, Through the system's browser). Left, in this order:
      - [ ] Frank: in Google Cloud, Credentials, the web client: add a second authorized redirect address for each server,
        beside the website's: `<API>/v1/auth/app/callback/google`. Dev: `http://localhost:5173/v1/auth/app/callback/google`;
        test server: `https://api-test.frank-orellana.com/v1/auth/app/callback/google`. Steam needs nothing.
      - [ ] Frank: switch on the test server's sign-in: in its `/etc/f-light-api.env`, `AUTH_SECRET` (`openssl rand -base64 48`),
        `AUTH_BASE_URL=https://api-test.frank-orellana.com`, `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, and for email codes
        `EMAIL_PROVIDER`, `EMAIL_FROM` and `EMAIL_API_KEY`; then `sudo systemctl restart f-light-api` (server README).
      - [ ] Deploy each server before new desktop builds go out: they call from `flight://game`, which an older server's
        `APP_ORIGINS` refuses.
      - [ ] Try both with real accounts: the installed and the portable Windows app, and the Android app on a phone (also with
        the app closed meanwhile, and cancelled).
      - [ ] Before launch: Android App Links instead of the app's own scheme, which another app on the phone can also claim.
      - [ ] iOS: a Universal Link back, and a `TokenStore` in the Keychain.
- [P] Account screen in Settings (`AccountPanel.vue`, `en` + `es` locales):
      - [ ] A "sign in to keep your progress on all devices" note on the welcome screen and
        after a first result worth keeping (never a wall before playing).
- [P] Finish P1 verification in a browser:
      - [ ] Google cancellation.
      - [ ] Session expiry.
      - [ ] Account switching.
      - [ ] Progress preservation.
      - [ ] The localized collision flow.
      - [ ] Email-only access after unlinking.
- [ ] Name suggestions.
- [ ] Optional persona import.
- [ ] Consistent cross-platform labels.
- [ ] Before deploying P3, apply migration 0008_handle_holds.sql to the target D1 database.
- [ ] Before public launch, review existing names against the
      [moderation rules](../ACCOUNTS.md#public-names).
- [ ] Add Sign in with Apple before iOS. Keep mobile achievement bridges separate from auth.
- [ ] Before deploying P4, apply 0009_account_deletion.sql and verify the scheduled purge
      in staging.
- [ ] Test live OAuth redirects.
- [ ] Test the first Steam launch.
- [ ] Test cancellation on another device.
- [ ] Review [registration and retention](../ACCOUNTS.md#registration-and-retention) with a privacy
      reviewer before opening registration: no age or country question, whether the game counts as made for a
      general audience (if not, it must ask the age), players under 13, usage reports on by default for guests
      (above all in the EU), store age signals and store deletion requirements.
- [ ] P2 device QA:
      - [ ] Phone, tablet, desktop and headset layouts on real hardware.
      - [ ] A controller over USB and Bluetooth, including browsers reporting identical layouts.
      - [ ] Sign-out across multiple tabs; the next player starts with clean progress.
- [ ] Privacy policy wording for linking the telemetry install id to the account on sign-in
      (ARCHITECTURE.md, Account sync; the endpoint and client call are in DONE.md).
- [ ] Publish privacy and terms pages covering stored fields, telemetry linking, retention,
      players under 13 (guests only, and how a parent reaches us), export and deletion. Keep IP addresses out of storage.
