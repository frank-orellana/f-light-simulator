# Terms and privacy notice: what is open

> **For agents.** Both texts are drafts for a lawyer: [TERMS.md](TERMS.md), [PRIVACY.md](PRIVACY.md). They say only what the
> code does or what Frank decided. "Where it comes from" lists the code behind each statement: change both together.
> Work left: [todo/accounts.md](../todo/accounts.md#terms-and-privacy-pages).

## Open points

The most important first. Each is a **[bracket]** in the texts.

1. **Usage reports in the EU and UK** (lawyer). The game asks there first ([DECISIONS.md](../DECISIONS.md)). To confirm: whether the few
   words in the menu's strip are enough without a link to this notice; whether Switzerland, or Jersey, Guernsey and the Isle of Man, need it too (they
   are not asked); and whether children may answer it.
2. **Who is behind the game** (Frank): the legal name, a person or the planned LLC, and that the contact address, privacy@cadetflight.com, takes mail.
   A notice without them cannot be published.
3. **Liability and warranty** (lawyer), above all for somebody who relies on the game for real flying.
4. **Players under 13** (lawyer): is it enough to say "13 or older", with no age question? Children who play as guests can still send usage reports (in the EU and UK only after a yes) unless
   they say that they are under 13, and they can always send a bug report with words and pictures.
5. **Law and disputes** (lawyer): which state or country, and which courts.
6. **Upgrade packages** (lawyer, before the first one): Frank decided on 2026-12-28 that the game is free, with packages sold later. Those need refund rules, and
   sometimes tax ones.
7. **Legal basis for each use, and data that leaves the EU or UK** (lawyer). Is a representative there needed?
8. **How players hear of a change** (Frank): in the game, by email or both. Neither exists yet.
9. **The game's final name** (Frank).
10. **The companies that handle data** (Frank): the mail service, and where players' API will run. If on Cloudflare: D1's
    [restore copies](https://developers.cloudflare.com/d1/reference/time-travel/) last 7 days on the free plan and 30 on a
    paid one, and cannot be turned off, and copies made with `pnpm db:pull` stay until somebody deletes them.
11. **How long copies of the test server's database are kept** (Frank). `pnpm test-site backup` makes one by hand on Frank's computer, and it stays until
    somebody deletes it. Each deploy and each restore leaves one on the server, and a deploy that works keeps the newest 3 there, however old.
12. **Pictures and videos of the game** (Frank): the draft lets players publish them and earn from them.
13. **Shared tracks** (Frank): may others copy and change them? Only once sharing is built.
14. **The map data's licence next to a store's copy protection** (lawyer): OpenStreetMap's licence limits such protection.

## Not what one expects

True today, and in the notice for that reason. Each could be changed instead.

- **The address of the Google or Steam picture** is kept, and never shown.
- **Crash reports from Chrome and Edge** come even with usage reports off, or before the player answered: the page's `Reporting-Endpoints` header asks for them.
- **The Windows updater sends a random number of its own** (`x-user-staging-id`, electron-updater).
- **Names given to controllers** are sent with usage reports. People may type their own.

## Where it comes from

| Statement | Code |
| --- | --- |
| Usage reports, their fields, the switch | core `telemetry.ts`; web `platform/telemetry.ts` |
| Who is asked first, and what waits for the answer | core `usageConsent.ts`; server `routes/usage.ts`; web `app/useUsageReports.ts`, `ui/BottomStrip.vue` |
| 180 days, daily clean-up | server `cleanUp.ts` |
| Copies of the database, and where the server is | server `scripts/testDatabase.ts`, `node/setup.sh`, `node/restore.sh`; its README, Backups of the test server's database |
| Browser crash reports | `apps/web/securityHeaders.ts`; server `routes/reports.ts` |
| Bug reports, and the day's record on the device | core `bugReport.ts`; web `platform/bugReport.ts`, `bugStore.ts`, `ui/BugReport.vue`; server `routes/bugs.ts` |
| Account, sign-ins, codes | server `auth.ts`, `steamPlugin.ts`, `migrations/0005_auth.sql` |
| What syncs and what stays | core `profile.ts`, `cloudProfile` |
| Download, deletion, seven days | server `routes/account.ts`, `d1/authStore.ts` |
| A week, for a sign-in | better-auth's default; `auth.ts` sets none |
| Internet address only as a limiter's key | server `index.ts`, `ipLimiter` |
| Maps and searches | web `platform/places.ts`; server `routes/places.ts` |
| Credits | `ui/MapDataCredit.vue`; geodata `place/osmLicence.ts` |
| Planned microphone and location | `securityHeaders.ts`; VOICE_COMMANDS.md |
