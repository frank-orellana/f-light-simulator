# Landing page of the test site

The first page of https://f-light-test.frank-orellana.com, in English (`/`) and Spanish (`/es/`); the game is at `/play/`.
Its design: `docs/design/README.md`, direction A. No framework and no packages: `buildLanding()` in `build.ts` fills in the
page and writes it to a folder. The step that puts the test site together calls it (`scripts/webTestSite.ts`).

| File | What |
|---|---|
| `page.html`, `page.css` | the layout |
| `page.js` | names the device it opened on, opens the popup, plays the first screen's motion; the page works without it |
| `texts/en.ts`, `texts/es.ts` | every text; `pnpm check` fails if a language lacks one |
| `pictures/` | the pictures, made by the commands under "Pictures" |
| `hero.ts`, `apps/web/e2e/landingHero.ts` | make the first screen's picture and its motion from the game |
| `pictures.ts` | makes the smaller pictures from screenshots |
| `contact.ts` | where players write to us. A placeholder until Frank gives the address: with it the page is not built, so `pnpm test-site deploy-web` stops |
| `build.ts` | the values from the build, and the file names by content |

## See it
```
node -e "import('./apps/landing/build.ts').then(({ buildLanding }) => buildLanding('dist/landing', { build: '2036', date: new Date(), contact: 'players@example.com', firstDownloadMB: 12 }))"
```
Then serve `dist/landing` with any static server. `?as=quest`, `android`, `iphone` or `computer` shows it as on that device.
Tests: `node --test scripts/landing.test.ts` (part of `pnpm check`).

## Rules
- **It has the game's security policy** (`hostedHeaders`, `apps/web/securityHeaders.ts`), which is the whole site's: no
  script or style inside the page, nothing loaded from another site.
- **Under 300 KB on a phone** with everything loaded, and the motion, which comes after that, under 250 KB more there and
  600 KB on a computer; the test counts them.
- **Nothing is said that is not so.** What isn't known (`firstDownloadMB`) or isn't there (`vr`) has no line. A store or
  installer that opens gets its link in `page.html` in place of its "Not yet".

## What it says, and where that is decided
Change the page with these:

| The page says | Decided in |
|---|---|
| what the reports hold; the IP address isn't stored | `docs/legal/PRIVACY.md`, `packages/core/src/telemetry.ts`, `apps/web/src/platform/telemetry.ts` |
| where the game asks before it sends reports | `packages/core/src/usageConsent.ts` |
| deleted after 180 days | `apps/server/src/cleanUp.ts` (the Worker by its cron, the Node server once a day). Backups are not cleaned, so it says so |
| Chrome and Edge's own crash report, of this page too | `Reporting-Endpoints` in `apps/web/securityHeaders.ts` |
| "Privacy and contact": guests only, no trackers, who sees the IP address, what is kept | `docs/legal/PRIVACY.md`, of which it says only what the test does today |
| F9, the bug tab, what goes with a report. "Contact me", only for who is signed in, is left out while the test has no accounts | `apps/web/src/ui/BugReport.vue`; `TEST_ACCOUNTS`, `apps/web/testServers.ts` |
| VR or not in a headset | the test build's developer features: `vr` (`apps/web/devFeatures.ts`), given to `buildLanding` |
| maps, lessons, race, missions and the setting's name | the game's locales and maps; the test compares them |

## What it sends
Frank wanted it out of the page (2026-12-30): one line says that it is a test version that sends information, and the popup says
what, and why. It is a `<dialog>` that `page.js` opens, so Escape, a click outside and the cross shut it. Without the script its
link still opens it, by its address (`:target`).

## Pictures
**The first screen**, still and motion, again after the plane, the radio or the place changed:
```
node apps/web/e2e/landingHero.ts    # a few minutes, with the graphics card to itself; needs the places server for Lake Tahoe
node apps/landing/hero.ts           # only the page's files again, from the same frames: other sizes or qualities
```
It opens the game at Lake Tahoe (KTVL) with the Cadet, and a pretend controller holds each pose of an 11 s loop while a frame is
taken. Radio and plane so always agree, as the game draws both. Look at the frames afterwards (`apps/web/.perf/landing-hero`):
stick right is the right aileron up, stick back the elevator up, rudder stick right the rudder to the right.

`--pilot X,Z` is where the pilot stands and `--radio UP,TURNS` how high and how small the radio is; with `--still` it takes only the
picture at rest, in half a minute, to choose them. The mountains must stay under the title and the sticks above four fifths of
the height, because a wide, low window (1920 x 950) cuts the picture there. Look at 1366 x 650 and at a phone too.

How it is shown: a picture of all the patches that differ from the still, which `page.js` puts on a canvas over it. No video: one
has colours of its own, so its edges would show, and browsers may refuse to start it. Each width of the still has patches of its
own, cut on the same pixels. They load after the page, and move only in sight. Not at all for those who asked for less motion or
less data; everyone else has a button to stop them.

If the part of the picture shown changes (`STILLS` in `hero.ts`), look at the page's sky too: `--sky` in `page.css` and `theme-color` in
`page.html` carry on the picture's.

**The others:** `node apps/landing/pictures.ts NAME FILE` cuts and shrinks a screenshot 1280 wide or larger (which part is in its table). Only of
maps cleared for publishing.

| Name | Its screenshot |
|---|---|
| `lesson` | `pnpm storyboard how-to-fly --plain --dir apps/web/.perf/plain`: the one called `rings`. `--plain` leaves out the game's texts, which are in one language |
| `cockpit` | `pnpm storyboard real-landing --dir apps/web/.perf/plain`: the one called `glideslope` |
| `race` | `pnpm renders --shots`: `game-a-race-view-1.png` |
