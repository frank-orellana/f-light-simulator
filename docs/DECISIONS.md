# Decisions

> **For agents.** Read only your area's section: Release · Accounts · Mobile · Desktop · Online · Flight ·
> Maps and content · Rendering and performance · Screen · Controls · Tooling.

Cheap to allow for now, expensive to retrofit. Check the sections for your area before building nearby code. Open questions first in each area, then what is decided (keep to these). The wording is as decided; reasoning lives in the area's design doc.

## Release

### Decided

- **Closed beta first** (2026-12-18): the January beta is closed, for invited testers, on the web
  (computer and phone browsers), a Windows download and an Android app sideloaded as an APK
  (Android 11 and newer). Store signing and store testing tracks wait for the developer accounts,
  which wait for the LLC (todo/accounts.md); until then test builds are unsigned, and those TODOs
  stay open. A public beta comes after the liability and LLC review "before public beta"
  (todo/accounts.md). Steam, the Quest store, the iOS app and multiplayer come after the beta.
- **The game's name is Cadet Flight Simulator, in short Cadet Flight** (Frank, 2027-01-01), the same in every
  language; its domains are cadetflight.com and cadetflight.app. The long name stands where the game presents itself
  (page title, landing page, stores, installer), the short one under an icon, in a sentence and with a channel
  ("Cadet Flight test"). "f-light" stays only where no player sees it: packages (`@f-light/core`), `F_LIGHT_*`,
  `~/.f-light`, storage keys, database names and the repository. Renaming those gains nothing and collides with all open work.

## Accounts

### Open

- **Accounts: email delivery.** Confirm sender domain and choose Resend (recommended for
  beta) or Postmark. As of 2026-12-15, [Workers Free](https://developers.cloudflare.com/changelog/post/2026-11-24-email-sending-workers-free/)
  sends only to verified destinations. [Resend](https://resend.com/pricing) offers 3,000/month
  with a 100/day cap, [Postmark](https://postmarkapp.com/pricing) 100/month free. Count retries
  and resets too. Recheck limits before launch and revisit SES at scale.
- **Accounts: launch review.** Review the seven-day deletion default and the rules for players
  under 13 with a privacy reviewer for each launch market and store before collecting account data.

### Decided

- **Accounts: email, Google and Steam** (2026-12-15): players may sign in with email, or with
  Google or Steam (OAuth on the web; Steam's own sign-in is OpenID and session tickets, not
  OAuth). Backend as planned: better-auth on Workers + D1, offline-first game, and signing in
  is never required to play. The work is under Accounts and online, "Accounts"; the choices
  still open are in Open above.
- **Accounts: email sign-in = one-time code first, optional password** (2026-12-15): players sign
  in with a 6-digit email one-time code (works everywhere including Electron, Capacitor and
  controllers) and may optionally set a password on their account (plus reset it via email code).
  Email delivery provider stays open in Open above.
- **Accounts: deterministic profile merger** (2026-12-15): offline edits across two devices and
  first-time guest sign-in both use a core merger (`packages/core/src/profileMerge.ts`) with
  per-category rules: monotonic `mergeProgress` for lessons, achievements and race bests; key-wise
  union / 3-way merge for `controllers` and `setups`; 3-way field-wise merge (newer `updatedAt`
  wins on same-field conflict) for preferences; `showWelcome` stays dismissed once dismissed
  anywhere. The scope and opt-out rules below take precedence over timestamps.
- **Accounts: unique `@handle` + free display name** (2026-12-15): like Steam, players have a
  free editable display name (never defaulting to their email) plus an optional unique `@handle`
  for leaderboards, multiplayer and shared tracks.
- **Account identity and linking** (2026-12-15). Only signed-in players can explicitly link
  another method. Never link by matching email. After verifying control of a matching email,
  tell the player "this email has an account, sign in to it and link from there."
  Keep one canonical `@handle` and `displayName`. Linking never overwrites either. Offer
  "Use Steam / Play Games name" when available and suggest an available sanitized handle
  during onboarding. Show both fields on cross-platform leaderboards, shared tracks and
  rooms. Use platform personas in store-native overlays.
- **Name moderation** (2026-12-15). Normalize look-alikes before checking both names against
  an open-source profanity list and reserving admin, official, support, staff, mod and f-light
  variants. Allow one handle change every 30 days. Hold the previous handle for 30 days.
- **Profile scope** (2026-12-15). Keep graphics and flight settings on each device. Sync touch
  and OSD separately for phone, tablet, desktop and XR. Key controller calibrations by
  controller, platform and transport. Telemetry opt-out wins. On sign-out clear account
  data from the device and retain device-local preferences.
- **Platform sign-in** (2026-12-15). Use the Steam session silently in the Steam build.
  Offer "Link email or Google" for cross-play in Settings only. Add Sign in with Apple
  before iOS launch. Play Games and Game Center initially provide achievements only.
- **Account lifecycle** (2026-12-15). Guests can play without registering. Provide JSON profile export
  and in-app deletion with a short grace period.
- **No accounts in test builds for now** (Frank, 2026-12-31): the hosted test site and the Android and Windows test apps have no Account
  settings and ask the server nothing about accounts (`TEST_ACCOUNTS` in `apps/web/testServers.ts`); he enables them later. The dev
  server, previews and players' builds are as before.
- **Accounts open only once Frank's LLC exists** (Frank, 2026-12-31). Until then the public test is for guests only: `TEST_ACCOUNTS`
  stays false, and the test server gets no sign-in keys (`AUTH_SECRET`, `AUTH_BASE_URL`, mail, Google, Steam).
- **Usage reports stay anonymous** (Frank, 2026-12-28): nothing links an install id to an account, signed in or not. The one
  exception is a bug report on which the player ticked "Contact me": it keeps both, and the box says so. Unticked, nothing
  of the account is saved with it.
- **Usage reports: ask first in the EU and the UK** (Frank, 2026-12-31), and in Iceland, Liechtenstein and Norway; elsewhere they are on
  from the start. The server says whether to ask, from Cloudflare's country header, and never stores or logs the country. Until the
  answer, and where the country is unknown, nothing is sent and no device number is made; the next start asks the server again. A strip
  along the bottom of the start menu asks (Frank, 2027-01-02), never in flight: it covers nothing, and says what is shared, why, and that
  Settings can change it. Both answers are equal, no answer is no yes, and who flies without one is asked again in the menu. It doesn't
  say "anonymous", as a random number for the device goes along. The choice stays on the device, and Settings can change it. The profile's switch
  is on for everybody who never touched it, so a player there whose switch is on is asked, also one who played before; what their
  device kept from then is deleted unsent. Who turned reports off, or said they are under 13, is not asked.
  Core `usageConsent.ts`, web `app/useUsageReports.ts`.
- **Accounts: no age or country questions** (Frank, 2026-12-28). Anybody can make an account, and guests send anonymous
  usage reports too (in the EU and the UK once they say yes). It replaces the check of US 13+ and the EU's 13 to 16. Somebody who
  tells us they are under 13 plays as a guest, through the launch. Parental consent comes later, if enough families ask, through a
  service such as Kids Web Services and not a flow of our own. How it works: ACCOUNTS.md, Players under 13.
- **Installed apps sign in with a token, the website with its cookie** (2026-12-28): an app's page is another site than the
  API, so its WebView sends no session cookie. The server gives a signed bearer token to the apps' own origins only
  (`APP_ORIGINS`), and the app keeps it in the system's secure storage (Android Keystore, Electron's `safeStorage`; later Keychain), never
  in localStorage or a log. The website never gets a token its scripts could read. Not cookies through Capacitor's
  native side: that replaces `fetch` for the whole game. How it works: ACCOUNTS.md, How the session travels.
- **Google and Steam in the installed apps: the system's browser, and a plugin of our own** (2026-12-28). The browser only proves
  who somebody is; the app swaps a one-use code for the session. Not `@better-auth/electron`: it keeps the code unhashed, leaves
  the browser signed in, and has no Steam or linking. How it works: ACCOUNTS.md, Through the system's browser.
- **Beta: optional sign-in** (2026-12-18), once the LLC exists (above): the closed beta offers sign-in (email code and Google)
  as an option; guests fly without it. So the staging setup (todo/accounts.md, P5 setup for
  Frank: Cloudflare, mail, Google) and the privacy and terms pages come before the beta.

## Mobile

### Decided

- **One Android app for each purpose** (Frank, 2026-12-25), each with its own name and ID, installed side by
  side: offline, test (the Test store) and, later, the public one. Same code; only the address, name
  and packed maps differ. None points at a developer's computer: the phone's browser does that. The
  tag at the top names the build and its commit ([Android debug build](TOOLS.md#android-debug-build)).
  Boston is packed in the test app to try it (82 MB more); other cities are to be downloaded.
- **Android 11 minimum** (2026-12-17). Ship and test the Capacitor app on API 30
  and newer. The Android 10 BV4900Pro stays in the browser only (Rendering and performance, Target device).

## Desktop

### Open

- **Desktop: PC VR route.** Electron's support for WebXR (PC VR through SteamVR's OpenXR) is
  not certain. If the prototype (todo/platforms.md, Desktop with Electron) shows it doesn't work, decide whether
  PC VR stays in Chrome and Edge only, or waits for a native client.

### Decided

- **Desktop: Windows and Linux first, macOS later** (Frank, 2026-12-28). Linux includes the Steam Deck. Windows needs a
  code-signing certificate to avoid SmartScreen warnings, and macOS an Apple developer account for notarisation, so macOS
  waits. The January beta's download stays the Windows one (Release above) until Frank says otherwise.
- **Desktop packaging: Electron** (2026-12-15): the desktop and Steam builds wrap the web game
  in Electron. Prototype first what could still hurt it (Steam overlay and Steamworks, gamepads,
  WebXR, several windows); the work is under Platforms, "Desktop with Electron".
- **Desktop: a direct download besides Steam** (2026-12-18): the Windows app is also offered as a
  download outside Steam (our own site, or itch.io), with its own auto-update. The closed beta
  uses it before any Steam build. Signing waits for the developer accounts (Release above).
- **Desktop: Electron packaging tool: electron-builder** (2026-12-22, Frank). One config gives
  the Windows installer (NSIS, one click, for the current user) and, through electron-updater,
  updates from a static feed (R2, like the places), which the direct download needs; Forge's
  Windows updates go through Squirrel and an update server. The same config can make an MSIX
  package for the Microsoft Store later (the Store signs and updates that one), and an AppImage
  for Linux and the Steam Deck. Steam builds turn the updater off: Steam updates
  them. Built by `pnpm desktop build` (`apps/desktop/build.ts`), with a portable exe
  beside the installer: one file, unpacked once per build by our own script (`portable.nsi`), as
  electron-builder's portable target unpacks on every start.

## Online

### Open

- **Player-created content policy.** Tracks are intended to be shared and rated
  (`RACING.md`); decide what players may publish (tracks first, maps later) and how publishing
  is governed: owner-curated only, review before publication, or open publication with reports
  and takedowns. Also decide who can remove content and what licence contributors grant.
- **What the upgrade packages hold.** The game is free (Decided, below). Still to choose, before the first package: what is in one
  (aircraft, tracks, maps, higher-detail streamed map data), whether it is bought once or by subscription, and where it is sold. It affects
  accounts, stores and geodata delivery.

### Decided

- **Free, with upgrade packages later** (Frank, 2026-12-28). The game launches free, with nothing to buy. Packages that add to it come
  later. The terms promise that nothing free today becomes a charge without the player's yes (legal/TERMS.md, "Upgrade packages"; Frank, 2026-12-29).
- **Realtime networking** (2026-12-15). Use one Durable Object per room behind the Worker.
  Serialize joins, countdowns and results there. Keep room rules portable in core,
  with Cloudflare bindings in server index.ts. Use the same WebSocket relay for phone
  control. A short-lived single-use pairing code grants input for one pilot only.
  Discard stale sequences and release held controls on disconnect. Measure relay latency
  before adding direct WebRTC. Clients simulate locally and the room validates crossings
  as in RACING.md. D1 stores durable results, never per-frame input.

## Flight

### Decided

- **Full-size realism** (2026-12-15). Share the RC flight-time switch. Realistic
  defaults to finite fuel on models with a tank, Relaxed to unlimited. A fresh flight
  refills the tank. Keep checklists available in both modes. In Realistic, open the
  preflight checklist on a fresh ground start, never on resume or an airborne start.
  Allow dismissal without blocking controls. Grading belongs to training.
- **RC realism** (2026-12-15). Selecting Realistic should enable the existing finite
  flight time (`realBattery`), Relaxed should default to unlimited. Keep the individual
  override and preserve saved choices on migration. Both modes keep voltage sag and
  the elapsed timer. A fresh flight starts with a full pack.
- **Relaxed and Realistic are presets, like the graphics ones** (Frank, 2026-12-28). Relaxed: no wind. Realistic: gusty wind. More settings may join
  them later. When the player changes a setting that belongs to the preset, it is called Custom. The flight-time and fuel rules
  above are part of the presets too.
- **Where an RC pilot stands** (Frank, 2026-12-25): 2 to 4 m from the aircraft, on every map and race. The game
  puts them there itself (core `pilotBeside`: just under 4 m, behind the left wing; nearer, the horizon is out of
  sight). Lessons keep the spots their scenes are made for.
- **A flight starts in the last view the pilot chose on that aircraft** (Frank, 2026-12-31, bug report 1231-STTWZ; until then only
  races did, 2026-12-25): free flights, missions and races, by core `openingViewOf`, kept in the profile (`views`). Before any is
  chosen, a race starts in chase and the others in the aircraft's own first view. Lessons set their own view, and in VR each
  aircraft starts in its own first one. A view the game set (a lesson, a replay, VR, a swap to a full-size aircraft) is not remembered.
- **Physics tests as data.** JSON cases (`packages/core/test/cases/`) that a port can rerun.
- **Core language: TypeScript.** Revisit (Rust or C++ to WebAssembly) only for a real
  console port or physics too slow in JS. Keep core small, pure and covered by the cases.
  Flight models are our own; JSBSim is a maybe for full-size aircraft (FLIGHT_MODEL.md).

## Maps and content

### Open

- **Places bundled per build: which and how big** (2026-12-18). Pick, for each build target,
  which places go in its package, within that store's size limits (todo/platforms.md, Shared
  release checks). The rule for how is under Decided, "Places bundled per build".

### Decided

- **Scenery is finished when it looks right from 300 m** (2027-01-01, Frank), until the beta. What only shows from nearer goes on the list for after it
  (todo/maps.md), however easy it seems. Faults are looked for with a command that ranks them over a whole city, and put right in batches with one rebuild; work on
  a single place only for the landmarks that Frank chooses.

- **Where a free flight starts** (2026-12-26, Frank). Each map has named places, each offered to the
  aircraft there is room for; RC aircraft also start anywhere on the map. Nothing starts on water but
  an aircraft that floats. Full-size helicopters anywhere: still open. On a map without a runway, a
  full-size airplane starts flying, after a crash too (the National Mall: over the Potomac). The flying area is round the
  start when that is far from the map's middle (`core/starts.ts`, `session.ts`).
  An RC aircraft put where it can't stand starts in the air over it (Frank, 1231-ZVZCC, 2026-12-31), an airplane also where walls or
  trees leave it no way out: tried with the aircraft itself, 3 s with its controls let go (`core/flyingStart.ts`). A drone or helicopter waits there for its lever.
- **A map's picture is apart from its build** (2026-12-30, Frank: changing it must not mean rebuilding). It is in Git, and the
  index names it by its contents: `pnpm map-previews` (CONTENT_RELEASES.md, "Pictures of the maps").
- **Maps that are not released go to test builds alone** (2026-12-30, Frank: to test servers, never to production ones). They have
  a list of their own that only test builds read, and a store for players refuses it in its own code, not in a
  button: every store says whether it takes drafts (CONTENT_RELEASES.md, "Maps that are not released, in test builds").
- **San Francisco starts by the Golden Gate** (2026-12-31, Frank): drones and RC at Crissy Field,
  real aircraft at the airport as before (`USUAL` in `packages/core/src/starts.ts`).
- **The flying area takes in the map's city** (2026-12-26, Frank: from San Francisco's airport one flies to
  the city). A map in a city with a model of its own (`cityModels.ts`) has all of it and 2 km past it, besides
  the distance round the airport. A rule for every such city, not a setting (`flyingArea` in core `map.ts`).
- **Races have a limited world: the race area** (2026-12-23, Frank). A race draws only the world
  near its course, so it can use high-quality scenery and still keep the highest frame rate. This
  holds on real places and made-up maps alike.
  - *Outdoor races:* the world ends in haze at 25 to 500 m from the race line, the distance set
    per race track, not per map. Nothing is drawn beyond the haze. Flying close to the haze counts as leaving the
    flying area: a countdown starts, and when it ends the pilot restarts as after a crash. The
    countdown starts at the race's fly area polygon, inside the haze or along it, drawn by hand
    (or by an agent) to the track's shape and size. Its length has a default per kind of aircraft
    (for example 5 s for drones, 10 s for RC helicopters, 15 s for RC planes, 30 s for helicopters,
    45 s for airplanes; starting values, tuned after flying the races), which a race track may override. Reaching the
    haze does nothing: the pilot flies back, or on into nothing until the countdown restarts them.
  - *Indoor races:* the world is the indoor space alone. Where it has windows, a low-quality
    backdrop is drawn outside them (fake trees, mountains far off).
  - *Hybrid tracks,* partly outdoors and partly indoors, follow the outdoor rules.
  The distance is measured flat, so the area's edge is a wall at any height. The restart follows
  the track's crash rule (back at the previous gate, or from the beginning). It is about races: free flight, training and missions keep today's flying area. Design and open
  points: [RACING.md](RACING.md), "The race area"; the work: todo/maps.md, "Race areas".

- **Races are practice or ranked** (2027-01-02, Frank), against cheating. Practice may be offline, against oneself or friends on the same
  computer. Ranked is online, timed by the game and by the server, against everyone; only its times reach a leaderboard.
  [RACING.md](RACING.md), "Practice and ranked".

- **A race is flown in one flight mode** (2026-12-23, Frank). Changing the assist level starts the
  race again, so each time belongs to one leaderboard.

- **Geodata is the release manager** (2026-12-23, Frank). Use Geodata → Releases as the
  shared catalogue for places, permanent scenery and races. Editors save drafts and link
  to the relevant review. Keep one set of release checks per content type, regardless of
  where review starts. Build inclusion is a separate choice. Put future publication,
  history and rollback here. See [Content releases](CONTENT_RELEASES.md).

- **A race and its map's scenery are released apart** (2026-12-23, Frank). Each has its own draft;
  one Save draft and one Release… serve both, with a tick for each in the review. A race goes out
  only on scenery that is released, before or with it. Things moved between the two go together.
  See [Content releases](CONTENT_RELEASES.md).

- **Places bundled per build** (2026-12-18). Two separate marks on a place:
  - `release.shippable` (exists): whether its sources allow it to be distributed at all. An
    unshippable place is never bundled and never published.
  - `bundleIn` (to add): the build targets whose package includes it, from `web`, `android`,
    `ios`, `desktop` (the Electron download), `steam` and `quest`. Empty means online only.
  A shippable place not bundled in a build is still listed in the remote `places/index.json`, so
  that build downloads it on demand and keeps it in the place cache (TERRAIN.md, POI packages),
  and a player can pin it for offline flights. A bundled place plays offline from the first
  launch. Each build's packaging reads `bundleIn` to copy the places in and checks the total
  against that target's size budget. The web build bundles little, since the browser downloads
  everything anyway: there, "bundled" means cached by the offline service worker on first visit.
  Size per place (2026-12-27, from Frank's idea of 2026-12-23; core `placeBundles.ts`): 15 MB in a web,
  Android, iOS or Quest build, also for a place a race brings along; up to 40 MB in the desktop and Steam builds, for
  sharper imagery. The build totals stay.

- **The photo does not show what the game has itself** (2026-12-25). Every aerial photo, a place's own and the
  streamed tiles alike, is cleaned as it is built (geodata `place/cleanPhoto.ts`), never while flying: water
  takes the colour of the water round it, so bridges, shadows and boats go, and the ground under one of our own
  bridges takes that of the ground round it. A bridge or pier with no model of ours keeps its photo: better flat
  than gone. OpenStreetMap says where water and bridges are; it changes pictures only, and stays out of the terrain
  and the city models. A place may take its water's outlines from it (`waterSource` in its settings), for a sharp shore
  round pools seen close by; they come in its own `water.json`, not in the terrain. Changing the rules: raise `WORLD_PHOTO_VERSION` (core `worldTiles.ts`), and old tiles are made again. One large thing's shadow (the Washington Monument's) is lifted by `photoShadows.ts`, which has a `VERSION` of its own: only the tiles it lies on are made again.
  **Lawns that are pale in their photo are green** (2026-12-30, `photoLawns.ts`, with its own `VERSION`): cities photograph in early spring, before
  the leaves, and our trees are in leaf. By the map's parks, gardens, mown grass and churchyards, less what lies on them (paths, courts, beds, water,
  buildings); the photo's light and dark, worn earth and brick stay (a dry, tan playing field turns too: red is measured from the lawn's own colour close by). Not on golf courses, meadows, marshes and farmland, nor where the
  photo's lawn is green already or bare pale ground. The same all year: a lawn is green in autumn too. In the tiles and not in the shader: it costs
  the game nothing, reads the photo at its full sharpness, and the close-up pattern (`groundDetail.ts`), which goes by colour, then picks grass by itself.
  **The grass of airfields is green in patches** (Frank, 2026-12-30: "way more patchier to mimic real grass"; `photoAirfields.ts`, with its own `VERSION`): green spots
  of 2 to 60 m in straw, for every place with an airfield on the map, as far as 100-160 m from what is paved. The photo steers: darker or greener than the ground round it turns first, paler stays dry;
  an uneven pattern that never repeats does the rest. Worn and dry beside paving. The map does not say how wide a runway is, so grey against the straw is paving and keeps its photo, as do markings,
  ditches, woods and grass that is green already. Also in the tiles, so it costs the game nothing.
  **Yards are lawn-like and the ground of woods is litter and moss, where the photo is one of early spring** (2027-01-01, `photoYards.ts`, with its own `VERSION`): a pale pink-grey suburb under
  trees in leaf looked like sand. No list of places: the photo's own trees tell (where the land cover has trees and the photo shows them pale, and neither green nor sandy), so summer photos, deserts and dry hills
  stay as they are, but for one spot on the Grand Canyon's south rim that hardly changes. The limits (`LEAFLESS`, `SANDY`, `BARE_LIGHT`, `SPRING`) are measured on 1,200 z14 tiles: looser ones took the Grand Canyon's junipers, dark pines and snow, and San Francisco Bay's salt marsh, for leafless trees. Count western tiles again after changing them, with the photo that `imagerySourcesForTile` gives there. A yard is what lies within some 20-40 m of a house-sized building, as few towns have their residential areas on the map, in an edge that wanders; what has the colour of the streets close by is a drive, and
  stays, as do roofs, pools, brick, sand, marsh, fields, golf courses and works. A wood's ground is a dark brown to olive that suits summer and autumn alike: the same tiles serve both. Zooms 10 and 11 keep the photo as it was.
  **Photo under buildings is not made coarser** (2026-12-30, measured in downtown Boston and Back Bay): roofs hide 25-29 % of the photo at zoom 15 and 40 % at zoom 16,
  but the rest is the streets one looks at. Flattening only what is hidden saves 0.2-0.4 MB of the 1.6 MB a view loads, and no graphics memory: the windows that go with the camera have a fixed size.
  **Steep ground takes the colour of the rock round it** (2026-12-29, `photoWalls.ts`, with its own `VERSION` too): from above a cliff is a few pixels, often in shadow, and the game
  stretches those over the whole of it. By the heights' steepness, from 41° on and wholly from 57°, for every place, in zooms 12 and up.
  The photo keeps its own detail (plain rock colour looked softer than the smeared photo: Frank). No light and dark is painted from the 1 m heights: it put wavy patches on
  pale slopes and blurry streaks on near walls (2026-12-30, compared with and without at the same cameras). Those heights shape the mesh only.
  No rock layers are painted that the photo does not show: they would be invented. In the tiles and not in the shader, where it cost the
  phones up to a third of their frames.
- **Water is level, by the ground's own heights** (2026-12-25). A mesh of the ground may stray metres from it where it is
  coarse; water in it, no more than 0.3 m (geodata `place/levelWater.ts`, for maps and streamed tiles alike).
  Elevation data has water dead level, so the heights themselves say where it is: not OpenStreetMap, which stays out
  of the terrain. The United States' ground is the USGS's own of today (`place/usgsGround.ts`), as Switzerland's is
  swisstopo's: the old world tiles had wharf houses for ground in Boston's harbour.
- **Piers are boxes** (2026-12-25). OpenStreetMap's piers and docks come in tiles of their own (core `worldPiers.ts`, geodata
  `place/pierTiles.ts`), for any place. The file says where a deck is; the game, how high, from the water that it draws there.
  What is drawn is what is flown into and landed on. Their photo stays: it is all there is past the distance they are drawn at.
- **A place's sharp ground is world tiles, not stitched rings** (2026-12-18; replaces "Two-tier
  ground imagery" in todo/geodata.md). Each area of a place (a polygon, circle or painted tiles,
  with a zoom level) is either *Bundled*: the builder bakes the z/x/y photo tiles touching it, at
  its selected level by default, or *Streamed*, where only the shape goes in place.json and the
  game fetches tiles near the camera. Each place stores a photo once. Finer photos replace fully
  covered parents. Distant views use shared world imagery. The per-place **Include intermediate
  zoom levels** option also packs all parents through z9 for distant offline views. The game skips
  gaps before bundled photos. Independently, terrain follows the same areas up to
  Terrarium z15. The game allows detail zooms past 15 (to the source's native maximum, at most 19),
  reads a place's bundled tiles before streaming, and draws tiles finer than the terrain on their
  z15 ancestor's heights with few vertices, so only draw calls and textures grow. The stitched
  rings stay until `pnpm bench` at a place built both ways shows the tile version within the
  rings' cost (draw calls, triangles, GPU memory, frame time on Medium and on a Quest); then the
  rings, their files and their code go, with no fallback.
- **One version of each file format until launch** (2026-12-16): when a format changes, replace
  it: change the writer and every reader, rebuild the files, and remove the old one. No second
  version beside it and no reader for old files. This changes once the game is live.
- **Aircraft catalogue format** (2026-12-15). Keep specs and flight factories in typed core
  TypeScript. A catalogue entry can select a model and its parameters together, and the
  model generator already consumes those specs. Keep names in locales and glTF independent
  of behaviour. If a second engine needs the data, export versioned JSON from the same
  source and validate it on import, without maintaining a second editable catalogue.
- **Coordinates for world-spanning content** (2026-12-15). Keep tracks, missions and room
  positions confined to one map in its fixed frame (map id, x east, y up, z north in metres,
  absolute y as in RACING.md). For routes and rooms spanning real maps, persist WGS84
  latitude and longitude in degrees and altitude in metres above mean sea level. Tag the
  frame in new formats. Convert near the active origin for physics, accounting for origin
  elevation. Never save or transmit a client's floating offset. Existing tracks need no
  migration. Fictional maps have no geographic frame.
- **Map content boundary** (2026-12-15). Keep terrain, imagery, surveyed buildings,
  runways and gates in the geodata build. Each kind of aircraft's start spot is the place's
  own: authored in its settings in Git, written into `place.json` `spots` (2026-12-18). Put
  authored props and named spots that tracks and missions use in
  `maps/<id>/objects.json` (RACING.md). Tracks own their grids and missions own their
  triggers in separate versioned files. Resolve each against the stable map id (place id
  for a built POI), never a build timestamp. Reject missing references in the editor so
  rebuilding imagery cannot silently move a start or drop a trigger.
- **A city's skyline comes with the place** (Frank's idea, 2026-12-30: Logan offline should see downtown): only what is over 60 m within
  7 km, by one rule at the build, in the streamed tiles' own format and shapes, 372 kB for Logan (TERRAIN.md, Skylines).
- **Engine-neutral content.** glTF models, JSON maps, places and tracks; no Babylon-only formats.
- **Models are files of named parts** (2026-12-22; [MODELS.md](MODELS.md)). Our own small JSON
  format is the source; glTF is built from it and never edited. One mesh builder in core serves
  the editor and the build. The editor is a mode of the track builder, and agents connect to it
  (MCP in its dev server, for programs on this PC only, though the editor they work in may be
  open on a paired phone; their edits land on the user's undo list).
  The forests' trees are the library's too, made of our own shapes ("The game draws the tree set", below), no longer from a Blender script. The Cadet proved the model first, its flight spec measured from
  it, with typed values where a shape cannot tell; Frank flew both and it replaced the old Cadet.
  A model put in another is a copy, taken again only when asked, never a reference.

## Rendering and performance

### Decided

- **Multiple simultaneous views** (2026-12-15). Use one engine and scene per window.
  On web and mobile, add a radio render target only when visible in Ground view.
  Split goggles duplicate one image by default, with two camera viewports for stereo.
  What lies over the flight is drawn once for each eye (`EyeViews.vue`); menus and questions are not, so the
  view splits only while flying. On a phone it also needs a controller and the full screen on its side.
  WebXR owns the two eye views instead. Disable the radio pass in both headset modes
  to bound cost. On Electron, give each extra monitor its own window and scene fed
  by snapshots from the primary simulation. This avoids cross-window frame copies
  but duplicates GPU resources. Gate extra windows on the two-monitor prototype.
- **No shader function takes an array longer than 16** (2026-12-26). Chrome from 160 where it draws with OpenGL
  (Android and Linux; on Android for everyone from 2027-01-05), and WebKit on Linux from build 2413, take any array
  handed to a function for that many textures (ANGLE commit 51fdd109746b, not mended there on 2026-12-26), and refuse
  the whole shader above the device's limit, 16 on many phones. Read the array as a global or a uniform instead.
  Babylon's PCSS shadow functions did it, so `sceneryShade.ts` cuts them from its shader: contact hardening
  shadows (`useContactHardeningShadow`) don't work here. Safari draws with Metal, where ANGLE doesn't check this;
  not tried on an iPhone.
- **Tree work has to serve any tree we may come up with; all other tree work is stopped** (Frank, 2026-12-26, stricter
  2026-12-29). Any tree may change or be gone tomorrow: the game's own kinds, Blender's, and those in the model library.
  The test: would it still be of use, unchanged, if every tree were swapped for another tomorrow?
  - Goes on: what takes any model from the library and works the rest out from it (its levels, far pictures, what is
    solid), and how trees are placed, batched, faded, shaded and measured, whichever they are.
  - Stopped: anything for one set or kind, such as new trees or pictures from Blender, or a number in the code that fits one tree.
  - A tree is used to try such work, never as its goal: try it on two that differ much, such as a maple and a pine.
  - How the trees in the model library look is Frank's own work in the model editor.
- **The game draws the tree set `game-models`** (Frank, 2026-12-30: "start using the new trees"). Decided with it:
  - Its files are `apps/web/public/trees`, and what is solid of them core's `data/trees.json`, both in git;
    `../data/trees/game-models` is where they are made.
  - The trees from before, and all code that made or drew them, are deleted (Frank, 2026-12-31: "let's start removing it all").
    What they were: docs/others/history/TREES.md, "The old trees". `?tree_set=` still compares any set that `pnpm tree-set` makes.
  - The physics knows only the game's own trees: with `?tree_set=<set>` an aircraft still hits those. Good
    enough to compare looks and speed.
- **Near trees are drawn only where the camera looks, and the radio's video shows trees as pictures only** (agent, 2026-12-30;
  TREES.md, PERFORMANCE.md, "What the near trees cost"). The video is at most 512 px wide, and models cost it as many triangles as the
  whole screen. No coarser models for the far ones of the nearest trees yet: docs/todo/trees.md has the numbers.
- **In VR only trees beyond 400 m have soft edges, nearer ones hard** (Frank, 2026-12-31; PERFORMANCE.md, "Distant trees that flicker").
- **On Low a tree is a model only where its picture has too few pixels for the screen** (agent, 2026-12-30; TREES.md, "In the game"). From the air near
  models cost the Blackview 5 to 7 frames a second there and showed nothing the pictures do not. Medium, High and Ultra keep the reach and shape
  that Frank approved on 2026-12-29 until Frank has seen pictures: on High and Ultra models would end at some 110 m for a tree of 15 m at 1,080 lines,
  not 500 m (`?tree_sharp=1` shows it).
- **Small faults of the new trees left as they are** (agent, 2026-12-30): leaf cards seen edge-on from close above (TREES.md, "Known problems"), and
  far pictures made smaller on a device that takes at most 4,096 px, where the change does not show (TREES.md, "Tree sets").
- **Target device: the kPad** (Frank, 2026-12-26): 60 fps on Low, 40 to 60 on Medium. The Blackview BV4900 Pro
  is not the low bar for phones (Frank, 2027-01-01): it is for stress and regression tests only. No work is done to make the
  game playable on it; what is slow there alone stays slow. Both may run High or Ultra too where it helps to find a fault.
  Follow ARCHITECTURE.md "Performance"; anything that trades looks for speed joins the graphics presets.
- **Distant mountains only where there are any to see** (Frank, 2026-12-28), on High and Ultra: very coarse, with a
  low-resolution photo. One rule at the build decides, from the skyline's angle, not a list of places (Zurich and El
  Salvador have them, Boston none). About 100 kB a place, so they are files of the place, not streamed (TERRAIN.md,
  Distant mountains).
- **Speed before looks are cut** (Frank, 2026-12-24). Get speed from architecture and code first, and
  check whether a bug is what costs it. Making the game look worse is the last resort. The scenery is
  not complicated yet, so mid-range devices should run it well, and the HP Pavilion, which ran
  decently on High, should keep doing so. Its practice field on High, full screen in Firefox: a middle
  scene of 56 fps on 2026-12-15 and 58 on 2026-12-23, the woods 24 and 26. Boston on High is at 26
  (2026-12-24). Taking out what should not be there, such as trees standing in streets, is a
  correction, not a cut.
- **Where trees stand is one rule for every place** (Frank, 2026-12-24), in the geodata builder and so in
  what is streamed: no hand-made exceptions for a street or a city. What the map says decides (geodata
  `treeClearings.ts`, core `treeBlocker`), and no tree stands on ground steeper than 45° (`steep.ts`). Changing the rule raises `WORLD_TREE_RULES`, and old tiles are made again.
  Where a city publishes its trees, those stand and none are made up among them (`cityTrees.ts`): a dataset for a whole city, not an exception by hand.
- **The automatic preset also goes up, to High or even Ultra** (Frank, 2026-12-29), where measuring the room is cheap and the
  player has not chosen a quality. It must never swing between two, nor make a flight stutter: the change waits for the next
  flight's loading screen, and one that failed is not tried again on that device until the next release. Frame rate comes
  first: a faster screen keeps at least 60 % of its rate (72 of 120 fps). Rule: ARCHITECTURE.md, Performance, Presets.
- **Vegetation by distance, one forest for all.** Presets only move the detail rings and thin
  the far forest; every tree is solid, and near trees are drawn on every device (TREES.md).

## Screen

### Decided

- iPhone and iPad: with the ringer switch on mute the game stays silent (Frank, 2026-12-27): sounding anyway
  would stop the player's own music.
- **Fall is the default season** (Frank, 2026-12-25). A player who already has settings keeps theirs.
- **OSD per aircraft category** (2026-12-13): airplanes, helicopters and drones each have their
  own elements and layout (core `OsdSettings.layouts`, `OSD_ITEM_CATEGORIES`). The drone OSD is
  drawn on a canvas so WebXR can reuse it. Open: are shown elements and flight data fields per
  kind too (now the same for every aircraft)?
- **Esc in full screen** (2026-12-23): Esc is the game's menu key everywhere, but a browser
  leaves full screen on it and keeps the key. Where the Keyboard Lock API is (Chromium,
  Electron), the game locks Esc while in full screen: a press opens or closes the menu, and
  holding it leaves full screen (the browser says so at the top). Elsewhere (Firefox, Safari) Esc
  leaves full screen only, and full screen left by Esc or the browser while flying opens the
  menu over the paused flight, so the player gets what Esc is for either way. The game's own
  Full screen button leaves without pausing (`ui/fullscreen.ts`, `onFullscreenLeft`).

- **The OSD on the video of RC aircraft** (Frank asked what airplanes and helicopters show, 2026-12-26). The camera's picture comes
  with what the flight controller draws on it, so the radio's screen shows it for every RC aircraft, and so do the FPV views of drones and RC helicopters and the Onboard view of RC airplanes.
  Each as its usual firmware has it, all of one family and look: drones [Betaflight](https://github.com/betaflight/betaflight) (it lists
  wings too, but most airplanes fly iNav or ArduPilot); airplanes [iNav](https://github.com/iNavFlight/inav/blob/master/src/main/io/osd.c) or
  [ArduPilot](https://ardupilot.org/plane/docs/common-osd-overview.html), with height, speed and the way home from the GPS; helicopters
  [Rotorflight](https://github.com/rotorflight/rotorflight-firmware), built on Betaflight 4.3, with the rotor's speed. An RC airplane's cockpit view is
  a pilot's seat, not video: no OSD there.
- **The Onboard view is back, for RC airplanes only, with that OSD over the whole screen** (Frank, 2026-12-29). Drones and RC helicopters have their FPV
  camera, on the nose as on real ones, and real aircraft their cockpit, so none of them has it, and it is not offered in a headset (motion sickness, like Chase).

- **The Ground view's radio on a screen is small, leans back, and is the player's to place** (Frank, 2026-12-29: it took too much of a phone's screen).
  In flight one finger or the mouse moves it, two fingers or the wheel size it (50 to 300 %), and a double tap or click puts it back. Place and size
  are kept in the OSD layout, per kind of aircraft and window shape. In its default place it still grows up to 1.4 times as the aircraft goes away; once
  moved or sized it keeps the size the player gave it. Its middle never leaves the screen or goes under a touch stick, so it can always be taken again
  (`ui/osd/radioPlace.ts`). The renderer's camera and the CSS of the OSD and snow lean by the same numbers (`render/radioView.ts`): change them there only.
- **A drag on the view moves the picture with the finger** (Frank, bug QSTTQ): in the RC (Ground) view it aims off the
  aircraft it follows, by the lens's angle, and goes back as the player's look setting says; a headset's Ground view takes
  no look. Its look controls turn it more slowly the narrower the lens, and Quick views act as Back there. In the Chase
  view, whose camera goes round the aircraft, a drag that begins on ground nearer than the aircraft turns the other way
  until let go; in flight the ground below the aircraft is mostly beyond it, so there nothing is reversed.

## Controls

### Decided

- **The internal controllers app is rewritten from scratch** (Frank, 2026-12-28), in a new folder, with new designs. The old app is
  frozen until then: CONTROLLER_SETUP.md. The players' setup in the game is good as it is: it changes only to repair a fault.
- **Spanish: "mando" is the device, "control" what it moves** (2026-12-31). Gamepads, radios and headset controllers
  are a "mando"; a "control" is a flight control, such as the rudder. Only the names of an airplane's own controls in its cockpit and checklists stay "mandos". A yoke is a "yugo".
- **Controller-first menus.** Every screen works with a gamepad alone (consoles, TVs, Steam
  Deck); touch and mouse are extras.
- **Power on a stick that springs back starts at half with the stick let go** (Frank, 2026-12-24, after
  flying it): it feels close to a radio, and drones and RC planes change power all the time. "Holds"
  (power stays where it was left; full-size airplanes only, the others then go to half) and "Goes to zero" stay
  options the player picks (CONTROLLERS.md, Conditioning).

## Tooling

### Decided

- **Typed linting** (2026-12-20). ESLint with typescript-eslint and Vue essential rules checks
  application sources under apps/**/src and packages/core/src, including Vue scripts and templates.
  Enforce no-floating-promises (ignoreVoid false), no-misused-promises and await-thenable in
  pnpm check and CI. Handle background failures explicitly. Formatting and component naming
  are outside this lint configuration. Lifecycle races still need guards and tests.

- **Node 24 or newer** (2026-12-23), for development and CI only: the server runs on Cloudflare
  Workers and the apps don't use the computer's Node. It is the version inside our Electron, and
  Capacitor 9 needs it. CI runs the minimum, so it catches what only works on newer versions.
- **Capacitor 9** (2026-12-24): the page is drawn under Android's system bars on every version, and
  keeps clear of them with `env(safe-area-inset-*)`, so anything at a screen edge uses it. It targets
  Android 17 (API 37); the minimum stays Android 11, below which the WebView gives a bottom inset
  of 0 (seen on Android 10).
- **TypeScript 6.0, not 7 yet** (2026-12-23): `vue-tsc`, which type-checks the game and the tools'
  Vue screens, and typescript-eslint use TypeScript's JavaScript API, which TypeScript 7 (the native
  compiler) doesn't have. `vue-tsc` 3.4.4 can't start on 7.1.2, and typescript-eslint 8.77 accepts
  only versions below 6.1. Vue's replacement, `@vue/content-mapper`, is an alpha: in a trial of
  4.0.0-alpha.18 it checked the web game in 2.3 s instead of 14 and caught a planted error. Move to
  7 when that is released, lint can read `.vue` files with it, and `pnpm check --full` passes.
  Our own code is ready (2026-12-24): it passes TypeScript 7.1.2, and no test uses the old API. The
  options every project shares are in `tsconfig.base.json`, a project's own in its tsconfig.
