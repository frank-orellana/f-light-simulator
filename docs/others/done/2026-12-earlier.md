# Done: up to 2026-12-13

Finished items from 2026-12-13 and earlier undated items.

## Bugs and checks
- [x] Aircraft in the start menu: one 3D view is kept for the whole menu with every aircraft it
      has loaded, so choosing a map or an aircraft seen before no longer loads the model again
      (0.1 s); the likely aircraft loads under the welcome and the mode screen, before the
      scenery. With the trees planted a little each frame, the first aircraft shows about 2 s
      after the welcome closes where it took 14 s (a computer slowed 4 times).

## Flight simulator
- [x] Aircraft menu redesign: the start menu's aircraft choice includes the aircraft setup
      screen (`ui/AircraftSetup.vue`).
- [x] Raw channels mark the assigned inputs (2026-12-13): an outline and, under the value, the
      controls each drives (core `controlsByChannel`); green still means reading other than 0.
- [x] Whoop 75 fitted to the user's own whoop's blackbox; Blender model like theirs (4 mm ducts);
      FPV camera angle per aircraft, with the front ducts in view as on the real one.
- [x] Translations
- [x] Touch controls
- [x] Screen on screen: the radio screen shows the onboard camera in the Ground view.
- [x] On-screen sticks show the controls from any source; stick mode per pilot.
- [x] Graphics presets (low, medium, high) with a first-visit guess and automatic step-down.
- [x] Frame-rate telemetry (`performance` events).
- [x] Test field: 1 km perimeter, trees, hills beyond, distance from the start in the OSD.
- [x] Perimeter: 60 s countdown to fly back inside (30 s out of sight from the ground view),
      then the aircraft is reset. Chase and cockpit views fly as far as the world terrain is
      baked.
- [x] Stall warning on the OSD.
- [x] Saved controllers: copy as text, paste, use for another controller, delete.
- [x] Controls by aircraft (2026-12-13): the controller setup groups switches and levers into
      All aircraft, Drones, Airplanes, Helicopter and Simulator (core `auxGroups.ts`), and one
      input may drive controls of different aircraft, e.g. flaps and turtle mode.
- [x] Tourer: cabin with live instruments, 160 hp piston engine, flaps (F/G keys).
- [x] Assist levels (easy, trainer, sport, acro) for quads and airplanes, picked on the start
      screen or by a flight mode switch once moved; shown on the OSD.
- [x] Whoop 75: the first drone, flown through its FPV camera.
- [x] Controller icon (top right): set up, not set up, none.
- [x] Fast forward 1×, 2×, 4×; telemetry per view with the version each device ran.
- [x] Trees are solid (the share drawn at the scenery detail); controllers named by model,
      setup copied from another controller in the controller dialog.
- [x] Tree collision on airplane wings (2026-12-13): a hard point halfway out each wing
      (`tricycleContacts`), so a trunk between the tip and the fuselage is a crash.
- [x] Drones stuck in walls or the ground (2026-12-13). Reproduced headless, flying drones
      into gates and the town's structures: thin gate parts trapped 5" racers (a post between
      their contact points, points pushed out of opposite sides, a post's top under its beam),
      and a drone on its side sank into the ground. Fixed in core: a point leaves by the face
      it came in by, never into another solid; hard points ten times stiffer; a centre point
      on quads (FLIGHT_MODEL.md, Contacts).
- [x] Whoop crashes less strict (2026-12-13): crash speeds per quad (`QuadSpec.crash`); the
      Whoop 75 survives 10 m/s landings and 12 m/s frame hits, the Racer 5 keeps 6 and 7.
- [x] Restart where the crash happened (asked for 2026-12-13): already a setting, Settings >
      General, "After a crash, restart where it happened". Races keep their track's own rule.
- [x] Controller setup lights up what is used (2026-12-13): in the Controls tab, the row of the
      control whose input is being pressed or moved; in the Raw tab, that input (strongly, for
      a moment after it changes; `ui/movedInputs.ts`).
- [x] Controller setup asks before leaving unsaved changes (2026-12-13): Back, Cancel or Esc
      offer Save and leave, Leave without saving or Keep going, as the guided calibration does.
- [x] Several controllers connected (2026-12-13): the welcome screen lists each with its own
      state and Set up button; the controller setup and the guided calibration's first screen
      can switch to another connected controller.
- [x] Connect screen hint (2026-12-13): a controller that is not found may need a driver or
      another connection, e.g. a Switch Pro over USB on Windows needs Steam's driver.
- [x] Controller setups record where they were made (2026-12-13): each save keeps `madeOn`, the
      coarse browser and OS ("Edge 143 Windows") and the controller as the browser reported it
      (id, mapping, axis and button counts), and exports carry it. The browser does not say USB
      or Bluetooth, but what it reports differs between them (CONTROLLERS.md, Gaps 8).

## Trees and vegetation
- [x] Tree draw-call readout: `?debug=1` shows draw calls, instances and triangles per pass
      (`render/treeStats.ts`).
- [x] Cheap wins: a tree view distance on High too, with a fade; trunks to 800 m; shadows
      from near trees only; the radio screen draws near trees only. See TREES.md, Step 2.
- [x] Fair trees: every tree solid on every device; full density near the camera and the
      aircraft, thinning only far away.
- [x] Tree models in tiles × levels of detail, with floating-origin safe shaders (for the
      models; `render/vegetation.ts`).
- [x] First tree model, an oak, end to end (TREES.md Step 3).

## Aircraft and modes
- [x] Floating race poles count a pass above and below them, like a bar past its ends. The
      shared pole/bar/inclined-pole component remains a Race mode follow-up in TODO.md.
- [x] Racer 5 (five-inch, 4S): a second QuadSpec on the same model; open props, built by
      apps/tools/asset-pipeline/models/racer.py.
- [x] Training pursuit: moving 3D orb along a Catmull-Rom spline with adaptive pacing, halo
      progress ring, and ribbon trail (`packages/core/src/training.ts`, `render/training.ts`),
      integrated into `rc-plane-turns`, `fpv-drone-forward`, and `rc-heli-forward`.
- [x] Training telemetry (2026-12-13): `tutorial_start` and `tutorial_finish` (TRAINING.md,
      "Onboarding, progression, achievements & telemetry"), sent when a lesson starts or is
      replayed, and when it ends or is left, replayed or replaced before the end.
- [x] Brakes for airplanes: a wheel brake control (B key, a button, trigger, lever or pedal
      in the controller setup) and an automatic-brakes-at-idle choice in the aircraft setup.
- [x] Turtle mode for drones (flip back over after a crash, as Betaflight does): easy and trainer
      flip a quad lying on its back or side on their own; a `turtle` switch does it with the
      sticks in any level (`quadcopter.ts` turtle). A hard crash still waits for the reset.
- [x] Tips for first-time racers (race menu, loading screen or the results): tilt the drone
      camera up in the settings to fly faster (lower it to fly slower), acro is faster than
      angle or horizon, look at the next gate and not the aircraft, take wide turns into
      poles. Show one at a time; no string in code (all locales).
      Done: on the race results, one per race (`race.tips` in the locales, `ui/raceTips.ts`).
- [x] Race starts (2026-12-13): a new track has one start slot; a track may list several, and
      each pilot gets a free one at random (`race/runner.ts`, `slotOf`). Test flying from a slot
      in the track builder keeps that slot alone.

## Screen and settings
- [x] Hide unreleased features (modes, aircraft, maps) in release builds; show them in dev.
- [x] Crash view circles the aircraft (2026-12-13): the chase camera shown after a crash goes
      slowly round it until the reset.
- [x] Radio screen shows a drone's FPV camera (2026-12-13), not the small view from above it.
- [x] OSD sizes (2026-12-13): each element can be drawn from 50 % to 300 % (Settings > OSD,
      Size), growing from its corner or edge; the radio screen's video follows its size.
- [x] Race guide from the pilot's own start slot (2026-12-13), on tracks with several slots.
- [x] "Don't show this again" on the welcome screen is saved (`showWelcome` in the profile).
- [x] The sound pauses while the page is hidden (another tab, the phone's screen off) and goes on
      when it shows again.
- [x] Map names show in portrait on a phone: the cards are as high as they need, they were
      squeezed over the names.
- [x] Welcome screen: it closes by itself after 3 s instead of 10 when it isn't the first visit,
      and the start menu loads under it, its aircraft first.
- [x] A button beside Full screen turns the page between portrait and landscape, on phones and
      tablets in full screen where the browser allows it (Android; iPhones have neither).
- [x] Look left/right and up/down, in controller setup: an arrowhead each way; the one to press
      blinks orange and turns green once found.
- [x] Frame rate overlay: one value a line in columns of a fixed width, the dev server's extra
      lines twice a second, so it no longer changes size. A release shows only the frame rate and
      its ms, as before.
- [x] Flaps in the OSD: a wing with its flap turned as far as it is, a mark for each notch and one
      where the lever is, and the angle; always there on an aircraft with flaps, so the box keeps
      its size. Also between the touch buttons, now arrows.
- [x] RC flying area: 1.5 km each way from the ground view (was 1), and the radio's picture is
      lost in snow at that edge: it starts a quarter of the way out and thickens to 95 %.
- [x] Ground view: it zooms by itself to keep the aircraft's span at a thirtieth of the screen's
      height, and the player zooms on top of that (pinch or Ctrl + wheel, 0.25 to 4 times; also in
      Settings > Graphics). The radio's screen grows up to 1.5 times as the aircraft goes away.
- [x] Ground view's field of view: it was 52 degrees near the pilot but 14, a telephoto lens, as
      soon as a 1.4 m plane was 40 m away, so the trees behind looked close. Now 46 near, 24 at
      100 m, and 14 only past 170 m.

## Controller database
- [x] Shared controller data model in `packages/core`: source and status on facts, validation,
      stable ids, browser/platform detection, layout matching, action mapping, SVG drawings and
      tests.
- [x] Server database in `apps/server`: D1 and memory stores, checked record and image routes,
      protected owner facts, shipped defaults, telemetry view and tests.
- [x] Looked-up controller seed and dev-screen import, covering the listed radios, gamepads and
      Quest remotes without overwriting owner edits.
- [x] Dedicated dev manager in `apps/tools/controller`: controller list and detail editing, images,
      telemetry, capture and mapping, known issues, shipping layouts, gamepad navigation and
      localized UI. Implementation landed in the recent controller-manager commits; testing
      each physical controller remains in TODO.md.
- [x] Quest 3 WebXR input path and basic VR test: each hand remote is an input source, the
      Ground-view test flies with them and shows a raw-channel board. Secure development access
      options are documented in CONTROLLER_DB.md. Capturing real hardware and completing
      in-VR mapping remain in TODO.md.

## Decide early
- [x] **Input sources as a list.** `input/sources.ts`.
- [x] **More than four controls.** `Controls.aux` (collective, flaps, gear, flight mode, arm).
- [x] **Assist modes as a layer.** Core `assist.ts` (easy, trainer, sport, acro), flown by a
      quad's flight controller (`quadcopter.ts`) and an airplane's stabiliser (`stabiliser.ts`).
- [x] **Terrain in parts (streaming), part done.** Floating origin for the renderer, world
      tiles on a global grid streamed around the camera, physics on them (TERRAIN.md).
- [x] **Game rules outside the UI.** Core `session.ts` (`FlightSession`) owns the clock, the
      field and the crash and perimeter resets. New rules (missions, races) go there or beside
      it, never in Vue. Each UI only shows state and sends commands.

## Geodata
- [x] Made `data/index.sqlite` (`sources` table + `usable_imagery`/`needs_work` views) the single
      runtime source of truth, removed duplicate `catalog/imagery_sources*` CSV/schema files,
      verified licences for FAA NASR, MassGIS 2023/2025, Colorado, AWS Terrain Tiles, Poland GUGiK,
      NRW DOP, Ontario OGL, and NSW Spatial Services, verified MassGIS 2025 live up to z20, and
      renamed `data/tiles/README_FOR_CLAUDE_CODE.md` to `data/tiles/README.md`.
- [x] Merged `data/tile-fetcher` and `geodata` into one TypeScript project: unified
      `data/index.sqlite` syncing tile download jobs into `assets`, OurAirports global search
      enriched with FAA NASR runways in the Web UI, and no-op `index.json` diff avoidance.
- [x] FAA NASR 28-day cycle indexer (`pnpm airports`) and R*Tree CLI search (`pnpm places`).
- [x] Zero-extra-dependency local Node server + Leaflet UI for airport search, source coverage
      probing, tile-grid footprint selection, size estimation, and resumable tile downloads with
      `manifest.json`, `tiles.jsonl`, `missing.jsonl`, and `ATTRIBUTION.txt`.
- [x] Dynamic port fallback when `8787` is already in use, plus `start.bat` (`--open`) opening the
      actual bound port.
- [x] Image magic-byte sniffing (`sniffImageType`) so sources returning `application/octet-stream`
      (like MassGIS ArcGIS tiles) preview, probe, estimate, and download properly.
- [x] Blank solid-color JPEG detection (`isBlankTile` via scan-data entropy) so out-of-coverage
      WMS white tiles aren't misreported as imagery.
- [x] Region bounding-box geofencing across probes, tile previews (with Leaflet `bounds`),
      estimates, and downloads, plus optional `sample_bbox` override support.
- [x] Hover tooltips across controls, labels, policy/coverage badges, and job stats.
- [x] Automatic live reload (`node --watch` + `/api/live` SSE) for `src/server.ts`,
      `public/index.html`, and `data/index.sqlite` without opening duplicate browser tabs.
- [x] Make `apps/web` load `place.json` (starting with KGHG) so the sim and geodata share one real
      format (`packages/core/src/place.ts`), replacing hard-coded map definitions over time.
- [x] Add Vite dev proxy from `apps/web` (`/places-dev/*` / `/places/*`) to `apps/tools/geodata` + an
      intuitive **Build Place** workflow and button in geodata's UI (draft → live test in sim
      without hand-copying files, plus Sync to app for bundled airports).
- [x] Add procedural runway overlays in `apps/web` driven by `place.json`'s `runways` array
      (crisp asphalt/concrete texture, markings, numbers, thresholds) rendered over the flattened
      terrain rather than baked into aerial imagery.
- [x] Add `places/index.json` catalog merge in `apps/web` (bundled + remote override when
      `remote.version > bundled.version`, cached locally with LRU eviction) and enforce the
      licence gate in `apps/tools/geodata` (filter out non-recommended sources by default, keeping them
      available via toggle for reference/future licensing; block non-commercial/unverified sources
      from bundling or publishing).
- [x] Stream imagery on world terrain tiles (two-tier ground, Web Mercator `z/x/y` tiles): add
      UVs and `tiles/imagery/<z>/<x>/<y>.jpg` streaming (with parent-tile fallback and Cache API /
      LRU reuse) to `apps/web/src/render/worldTerrain.ts` (plus `worldBase` blending beneath
      `groundMaterial.ts` so the 2.5–7.2 km band is textured seamlessly), and bake matching
      `z9–z13` (512 px from `z+1`) imagery tiles in `apps/tools/geodata` from open regional orthophotos
      (MassGIS, US NAIP, etc.) with global EOX Sentinel-2 cloudless 2016 (CC BY 4.0) fallback.
- [x] Distant trees on the shared `worldTiles` `z/x/y` grid (`packages/core/src/worldTrees.ts`
      `FLWT` v1 `z14` tiles with normalized tile coordinates and per-tile local origins for
      float32 precision under floating origin; baked in `apps/tools/geodata` via `world-trees` /
      `build-place --world`, streamed in `apps/web/src/render/worldTrees.ts` as single-draw-call
      impostors per tile). Global 10 m trees & water now work everywhere via ESA WorldCover 2021
      AWS S3 COG Range reader (`apps/tools/geodata/src/place/esaWorldCover.ts`, CC BY 4.0) alongside
      Massachusetts 1 m C-CAP.
- [x] Shipped / sync status tracking in geodata: compares each built place in `data/places/`
      against the bundled copy in `apps/web/public/places/` (version, builder version, file
      hashes, and `index.json`), surfacing `Bundled ✓`, `Needs sync`, or `Draft only` on map
      tooltips and the POI detail panel. *(Later: also compare against remote prod R2 `index.json`
      once prod hosting exists.)*
- [x] Batch rebuild & sync-all in geodata: **Built Places** panel (`Rebuild outdated (N)`,
      `Rebuild all`, `Sync needed / Sync all`, Stop button, auto-sync shippable toggle, live
      progress bar + log) and CLI `pnpm --filter geodata rebuild-places [--outdated] [--world]
      [--sync]` (`apps/tools/geodata/src/rebuildPlaces.ts`).
- [x] Airport lookup for all airports (Phase 1): `StartMenu.vue` searches supported/bundled/online
      POIs (`filterPlaces`) and worldwide OurAirports + FAA NASR airports (`PLACES_BASE_URL/airports`),
      spawning immediately on procedural runways via `fieldMapFromAirport()` + streamed world tiles
      when no built POI package exists; geodata also supports building worldwide airports via
      OurAirports `runways.csv` + US NAIP / EOX Sentinel-2 defaults.
- [x] Global coarse world fallback (`z3` bundled + `z6` server) & dynamic on-demand tile baking:
      `worldTerrain.ts` keeps `WORLD_TILES.minZoom = 9` and synthesizes missing `z9` terrain chunks
      (`sampleSubChunk`) and cropped imagery UVs from `COARSE_ZOOMS = [6, 3]`; `pnpm --filter geodata
      world-global` bakes global `z3` (~1.2 MB bundled in `apps/web/public/tiles/`) and `z6` (4,096
      tiles for server/R2). On cache miss in dev (`apps/tools/geodata/src/place/onDemandTiles.ts`),
      `/places/tiles/{terrain,imagery,trees,buildings}/` dynamically bakes and caches `z9–z13`
      terrain (AWS Terrarium), `z9–z13` imagery (MassGIS / US NAIP / EOX Sentinel-2), `z14` trees
      (ESA WorldCover 10 m), and `z14` 3D buildings (`FLWB` v1 from OpenFreeMap MVT with real
      heights, streamed in `apps/web/src/render/worldBuildings.ts`) on the fly for any airport on
      Earth. *(Next: replicate this write-through tile cache in prod behind R2/CDN, review ODbL
      compliance or add a public-domain/CC-BY building source for prod bundling, and host the
      airport search index.)*

## Accounts and online
- [x] P2 profile scope. Kept graphics and flight local, partitioned touch and OSD by form
      factor, scoped gamepad calibrations by platform and reported connection, and made
      telemetry opt-out win conflicts. Preserved legacy layouts and model-only calibrations.
- [x] P2 shared devices. Clear the profile, sync cache, ghosts and linked install ID on
      sign-out or account switch. Tested conflict retries, offline edits, a delayed download
      after sign-out and an upload completing after another player signed in.
- [x] P3 public names. Shared English and Spanish moderation, reserved names and look-alike
      checks, registration fallback and localized feedback. Tested direct API validation.
- [x] P3 handle changes. Enforced atomic cooldowns and old-handle holds for 30 days in
      memory and D1. Tested clearing, unchanged handles, rollback, concurrent claims and
      exact expiry. Applied migration 0008 to an isolated local Wrangler database.
- [x] P4 registration. Added self-declared US and EU eligibility checks to account creation,
      guest fallback, and English and Spanish registration and telemetry notices. Tested
      email, simulated Google and Steam, and silent return for an existing Steam account.
- [x] P4 lifecycle. Added scheduling, cancellation, a seven-day default grace period, daily
      purge and a deadline in JSON exports. Tested both stores, cancellation boundaries,
      recent-session checks and export fields. Verified migration 0009 in isolated local D1.
- [x] P5 web preparation. Added Resend and Postmark senders, localized password reset,
      local OAuth callback routing, ignored Worker secret files and named staging and
      production templates. Verified local terminal OTP, export, deletion scheduling and
      cancellation, sign-out and Google redirect generation. Both remote targets passed
      dry runs with placeholder settings. Live integrations remain in TODO.
- [x] Server: better-auth in `apps/server`.
      - [x] Add better-auth (`better-auth/minimal`) with a D1 database adapter (`src/d1/authStore.ts`),
        kept behind the `Stores` seam (`src/stores/auth.ts`) so a move to Node/Postgres only swaps
        the adapter.
      - [x] Plain SQL migrations (`0005_auth.sql`, `0007_handles.sql`) for its tables (users +
        unique `handle`, sessions, linked accounts, verification codes), matching better-auth's schema.
      - [x] Mount its routes under `/v1/auth/*` in Hono (updated from `/api/auth/*`: Vite strips
        `/api` in dev so `/api/v1/auth/*` reaches it, matching every other `/v1/*` route and CORS).
      - [x] Make sure no IP address or full user agent reaches the database (`disableIpTracking`,
        session create hook, and D1 adapter sanitization; verified by tests).
      - [x] Rate limits on auth writes and Steam OpenID routes (`AUTH_RATE_LIMITER` in
        `wrangler.jsonc`, `allowAuthRequest` in `AppDeps`).
      - [x] Server tests for auth, email OTP + optional password, unique `@handle`, Google OAuth URL,
        Steam OpenID/linking/ticket, privacy, and rate limits (`apps/server/test/*.test.ts`).
      - [x] Document local setup (secrets, `.dev.vars`, routes, tests) in `apps/server/README.md`.
- [x] Email sign-in on the server: `emailOTP` 6-digit hashed codes, optional password via
      `POST /v1/account/password` & `change-password`, non-email default display name, server
      tests.
- [x] Resend and Postmark adapters with local terminal fallback. Password reset uses a
      single-use code. Remaining live checks are in the P5 staging checklist (TODO.md).
- [x] Mail wording in every locale (`en`, `es` in `apps/server/src/email.ts`).
- [x] A sign-in form in Settings > Account (`AccountPanel.vue`: OTP + optional password); the
      on-screen keyboard for controller-only entry is still in TODO.md.
- [x] Google sign-in flow in the web game (`startGoogleAuth` in `platform/account.ts`, redirects
      back to the current URL).
- [x] Steam sign-in on the web: Steam offers OpenID 2.0, not OAuth, and better-auth has no
      Steam provider (`src/steamPlugin.ts` + `AccountPanel.vue`).
      - [x] A small better-auth plugin (`/v1/auth/steam/start` and `/callback`): redirect to
        Steam with CSRF state cookie, verify with `check_authentication`, read the SteamID,
        and support explicit `?link=1` linking while signed in.
      - [x] Fetch the persona name and avatar with the Steam Web API (`GetPlayerSummaries`,
        `STEAM_WEB_API_KEY` secret); fallback placeholder email `steam-<id>@steam.invalid`.
- [x] Steam desktop ticket verified on the server with the Steam Web API
      (`AuthenticateUserTicket`, `POST /v1/auth/steam/ticket`); signs in to, or creates, the
      account for that SteamID.
- [x] Account screen in Settings (`AccountPanel.vue`, `en` + `es` locales):
      - [x] Sign in (email OTP, optional password, Google, Steam), sign out, and who is signed in.
      - [x] Linked sign-in methods: link and unlink Google and Steam, optional password (never
        unlink the last one; enforced both in UI and server-side via `allowUnlinkingAll: false`).
      - [x] Display name and unique `@handle` (`@f-light/core/account`, live availability check,
        `PATCH /v1/account/identity`).
      - [x] Schedule or cancel deletion (`POST /v1/account/deletion`), and export my data (`GET /v1/account/export`
        downloading `f-light-account.json`).
- [x] Profile sync: implement `ProfileStore` against the server (core `profile.ts` +
      `profileMerge.ts`; `platform/syncProfileStore.ts`):
      - [x] Server: get and save a profile per account (`GET`/`PUT /v1/profile`, `0006_profiles.sql`,
        `src/stores/profiles.ts`, `src/d1/profileStore.ts`), with `version`, `updatedAt`, and
        optimistic concurrency (`expectedUpdatedAt` → `409 conflict` with server `current`).
      - [x] Web: `syncingProfileStore` keeps the local profile, syncs on start, on sign-in,
        1.5 s after edits, and when returning online (`window.online`).
      - [x] Conflicts and guest first-sign-in merge through `mergeProfile` (`packages/core/src/profileMerge.ts`:
        monotonic `mergeProgress`, 3-way key-wise `controllers`/`setups`, 3-way field-wise preferences;
        see [profile scope](../../ACCOUNTS.md#profile-sync)).
      - [x] Error reporting for sync (`reportError` with `code: 'profile_sync'`).
- [x] Telemetry install id linked to the account on sign-in: server endpoint
      (`POST /v1/account/install`) and client call on sign-in / telemetry opt-in (privacy policy
      wording is in TODO.md).
