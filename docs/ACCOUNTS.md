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

Guests can play without registration. Existing players can sign in directly. New accounts
require a self-declared age band and country of residence, including first-time Steam
accounts. The server checks the declaration and signs an expiry for 15 minutes in an
HTTP-only cookie. The app does not save the age or country in the profile. A declined
check leaves guest play available and turns off usage reporting on that device.

The [market table](../packages/core/src/eligibility.ts) is provisional product policy.
It covers the US and EU only. The top band means 16 or older. Confirm each threshold,
age assurance, guest telemetry and the treatment of existing accounts with a reviewer.
Self-declaration does not verify age. EU thresholds for consent-based processing do
not establish a universal minimum age for accounts. Review the
[European Commission guidance](https://commission.europa.eu/law/law-topic/data-protection/information-business-and-organisations/legal-grounds-processing-data/are-there-any-specific-safeguards-data-about-children_en),
[Danish law](https://www.retsinformation.dk/eli/lta/2024/289) and
[FTC guidance](https://www.ftc.gov/business-guidance/resources/complying-coppa-frequently-asked-questions).

In Settings, a player can download JSON containing public identity, account email,
linked provider identifiers, cloud profile, installation links and any deletion deadline.
Session tokens, passwords, provider secrets and local device settings are excluded.

Scheduling requires a session less than 24 hours old. The default cancellation window is
seven days. Repeating a request does not extend it. Sign-in does not cancel deletion.
Until the deadline, use Settings on any signed-in device to cancel. The daily 03:00 UTC
job deletes due accounts, sessions, provider links, cloud profiles and installation links.
Usage events and errors follow their own 180-day schedule. Sign out to clear local state
on a shared device. Check backups, provider retention and store requirements before launch.
