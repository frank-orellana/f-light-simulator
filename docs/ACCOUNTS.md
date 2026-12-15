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
