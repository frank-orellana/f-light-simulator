# Terms and privacy notice: what is open

> **For agents.** Both texts are drafts for a lawyer: [TERMS.md](TERMS.md), [PRIVACY.md](PRIVACY.md). They say only what the
> code does or what Frank decided. "Where it comes from" lists the code behind each statement: change both together.
> Work left: [todo/accounts.md](../todo/accounts.md#terms-and-privacy-pages).

## Open points

The most important first. Each is a **[bracket]** in the texts.

1. **Usage reports in the EU and UK** (lawyer). They start by themselves, before the player sees any notice, and a random number is
   kept on the device for them. There, that may need a yes first. If so, the game needs a question at the first start, or reports
   off until then.
2. **Who is behind the game** (Frank): the legal name, a person or the planned LLC, and a contact address for players and parents.
   A notice without them cannot be published.
3. **Liability and warranty** (lawyer), above all for somebody who relies on the game for real flying.
4. **Players under 13** (lawyer): is it enough to say "13 or older", with no age question? Children who play as guests still send usage reports unless
   they say that they are under 13, and they can always send a bug report with words and pictures.
5. **Law and disputes** (lawyer): which state or country, and which courts.
6. **Upgrade packages** (lawyer, before the first one): Frank decided on 2026-12-28 that the game is free, with packages sold later. Those need refund rules, and
   sometimes tax ones.
7. **Legal basis for each use, and data that leaves the EU or UK** (lawyer). Is a representative there needed?
8. **How players hear of a change** (Frank): in the game, by email or both. Neither exists yet.
9. **The game's final name** (Frank).
10. **The companies that handle data** (Frank): the mail service, and where players' API will run. D1's
    [restore copies](https://developers.cloudflare.com/d1/reference/time-travel/) last 7 days on Cloudflare's free plan and 30 on a
    paid one, and cannot be turned off. Copies made with `pnpm db:pull` stay until somebody deletes them.
11. **Pictures and videos of the game** (Frank): the draft lets players publish them and earn from them.
12. **Shared tracks** (Frank): may others copy and change them? Only once sharing is built.
13. **The map data's licence next to a store's copy protection** (lawyer): OpenStreetMap's licence limits such protection.

## Ahead of the code

The privacy notice describes the state after these changes. Publish it only when they are in.

- [ ] Usage reports are not linked to an account. Today `App.vue` and `useProfileSettings.ts` send the install id to
      `POST /v1/account/install`, `user_installs` keeps it, and the export lists it. The texts `registerNote`,
      `dataNote` and `shareUsageNote` say so in both languages.
- [ ] Bug reports: "Contact me about this if needed", only when signed in, unticked. Ticked, the report keeps the account and not the
      install id. Deleting the account takes it off its reports.
- [ ] No age or country question, and "I'm under 13" turns usage reports off (decided 2026-12-28).
- [ ] A way to delete an account when a parent asks.

## Not what one expects

True today, and in the notice for that reason. Each could be changed instead.

- **A Google name becomes the public name** when Google makes a new account, often the player's real name (`auth.ts`, `user.create`). Starting
  as "Pilot" would avoid it before other players can see names.
- **Google's keys are kept unencrypted** in the `account` table (access and ID token, the library's default), though the game uses them for nothing
  after the sign-in. The address of the Google or Steam picture is kept too, and never shown.
- **Crash reports from Chrome and Edge** come even with usage reports off: the page's `Reporting-Endpoints` header asks for them.
- **The Windows updater sends a random number of its own** (`x-user-staging-id`, electron-updater).
- **Names given to controllers** are sent with usage reports. People may type their own.

## Where it comes from

| Statement | Code |
| --- | --- |
| Usage reports, their fields, the switch | core `telemetry.ts`; web `platform/telemetry.ts` |
| 180 days, daily clean-up | server `cleanUp.ts` |
| Browser crash reports | `apps/web/securityHeaders.ts`; server `routes/reports.ts` |
| Bug reports, and the day's record on the device | core `bugReport.ts`; web `platform/bugReport.ts`, `bugStore.ts`, `ui/BugReport.vue` |
| Account, sign-ins, codes | server `auth.ts`, `steamPlugin.ts`, `migrations/0005_auth.sql` |
| What syncs and what stays | core `profile.ts`, `cloudProfile` |
| Download, deletion, seven days | server `routes/account.ts`, `d1/authStore.ts` |
| A week, for a sign-in | better-auth's default; `auth.ts` sets none |
| Internet address only as a limiter's key | server `index.ts`, `ipLimiter` |
| Maps and searches | web `platform/places.ts`; server `routes/places.ts` |
| Credits | `ui/MapDataCredit.vue`; geodata `place/osmLicence.ts` |
| Planned microphone and location | `securityHeaders.ts`; VOICE_COMMANDS.md |
