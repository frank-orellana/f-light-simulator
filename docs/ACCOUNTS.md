# Accounts

Use [TODO](TODO.md#accounts-and-online) for current status and [Done](others/DONE.md#accounts-and-online)
for completed work. Guests can always fly offline. The following are release criteria.

## Engineering order

1. **Protect identity.** A new provider with a matching email must stop and explain how
   to link. An existing linked provider still signs in. Require an explicit action from
   the same signed-in player through callback completion. Preserve names and progress,
   reject transfers between accounts and keep at least one usable sign-in method.
   Test successful links, collisions, cancellation, expired sessions and account switches.
2. **Separate shared and local settings.** Apply the [profile rules](TODO.md#decide-early)
   to storage, sync and migration. Test offline edits and two players sharing one device.
3. **Moderate names.** Normalize confusables, enforce reserved names and profanity rules
   on the server, and test simultaneous claims and both 30-day deadlines.
4. **Complete account lifecycle.** Review eligibility before registration, including
   first launch on Steam. Test export, deletion, recovery during grace and final purge.
5. **Connect external services.** Verify email delivery and OAuth redirects in staging.
   Test silent Steam sign-in and mobile handoffs. Add Apple before iOS release.

## Owner and business milestones

Frank owns the checklist in [TODO](TODO.md#account-owner-and-llc). Development can proceed
with local test data. Before inviting public users, review privacy and business exposure.
Decide who will own the domain, code, billing and store listings before signing agreements.
If publishing as a company, allow time for entity verification before enrolling in stores.
Keep credentials in the relevant secret manager and out of this repository.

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
