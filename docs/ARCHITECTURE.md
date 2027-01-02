# Architecture

| Folder | Holds | May depend on |
|---|---|---|
| `packages/core` | simulation, game rules (`session.ts`), physics, input maths, profile types, telemetry contract | nothing (no DOM, Vue, Babylon, Cloudflare) |
| `apps/web/src/platform` | storage, keyboard, device detection, telemetry sender | core |
| `apps/web/src/render` | Babylon scene, reads state only | core |
| `apps/web/src/audio` | Web Audio synthesiser, plays core `sound.ts` levels | core |
| `apps/web/src/i18n` | locales, via simple-i18n-ts | |
| `apps/web/src/ui` + `App.vue` | Vue components and wiring; shows state, sends input, no game rules | all of the above |
| `apps/web/android` | Capacitor Android host, hardware Back via `platform/backButton.ts` | Android-mode web build, Capacitor App plugin |
| `apps/landing` | the test site's page at `/`, static files; the game is at `/play/` (apps/server/README.md, The test site) | nothing |
| `apps/desktop` | Electron main process, Windows packaging and flight test | built web game, local Worker in development, shared Playwright flight |
| `apps/server` | API (Hono on Cloudflare Workers, D1) | core |
| `apps/landing` | the test site's first page, in two languages: a small build function without a framework (its README) | `apps/web`'s fonts and drawings by path; `LICENSE` |
| `apps/tools/race-track-builder` | track builder and model editor, a dev tool (RACING.md, MODELS.md): panels, gizmos, picking; [drafts and releases](CONTENT_RELEASES.md) through its Vite dev server | core, `apps/web/src` by path (renderer, places); local translations |
| `apps/tools/app-updates` | gives the Android and Windows dev and test apps to the home network, and builds the newest `main` (TOOLS.md, Updating from the phone) | core; `scripts/android.ts` and `apps/desktop/build.ts` use it |
| `apps/tools/virtual-controller` | a Pico 2 W posing as a USB radio, and the tests played with it (TOOLS.md, Virtual controller) | core, `apps/web/e2e` by path; `apps/tools/game-controllers`, served to test it |
| `apps/tools/game-controllers` | controller manager, a dev tool (CONTROLLER_DB.md): edits, captures and ships the controller database through the server's API | core, `apps/web/src` by path (VR board); local translations |
| `apps/tools/geodata` | place and terrain data tools (`pnpm places build <ICAO>`, `pnpm --filter geodata world-terrain`; see TERRAIN.md) | core |
| `apps/tools/asset-pipeline` | build-time generators, run by hand: `pnpm models` (aircraft GLBs from their model files; Blender takes the menu pictures), `pnpm tree-set` (the trees' near models and pictures; TREES.md); `brand/` checks the build for forbidden brand terms | core |

`@f-light/core` is source-only: `import { x } from '@f-light/core/input'` resolves to
`packages/core/src/input.ts`; Vite and wrangler bundle it.

Design docs: controllers [CONTROLLERS.md](CONTROLLERS.md), training [TRAINING.md](TRAINING.md),
races, the track builder and map editor [RACING.md](RACING.md). Training and races share gate
geometry (core `gates.ts`) and neon materials (`render/neon.ts`).

## Server
Routers in `apps/server/src/routes/` take `Stores` (interfaces in `src/stores/`); only
`src/index.ts` and `src/d1/` know Cloudflare, so moving to Node/Postgres replaces those.
See apps/server/README.md for adding an endpoint.
In dev, the web app calls `/api/*`, which Vite proxies to `wrangler dev` on :8787, one shared
by every copy of the repo on the computer (`API_PORT` for a copy's own; apps/server/README.md).
**Telemetry** (`POST /v1/events`): anonymous, opt-out in the menu, asked first in the EU and the UK (`app/useUsageReports.ts`; in the strip of `ui/BottomStrip.vue`), install id is a random
UUID per browser. Events: `controller_seen`, `controller_saved` (type, channel
layout; never the name the player gave it, as no report carries what a player typed), `session_start`, and `error` (level warning/error/fatal, code, message, coarse
browser and GPU), which the server stores in its own `errors` table. Report errors with
`reportError()` in `apps/web/src/platform/telemetry.ts`. `platform/errors.ts` reports uncaught
errors (codes `uncaught`, `unhandled_rejection`, `vue`); others in use: `shader_compile`,
`profile_load`, `profile_save`, `load_stuck` (a model still loading after 30 s).
Some faults raise no error, so the game looks for them: `flight_start` and `flight_start_slow` (Fly
led nowhere, or took 30 s), `flight_not_finite` (a flight state that is no number; its steps
stop there and the aircraft is put back), `setting_not_kept` (a new setting `migrateProfile` does not know), `asset_load`, `place_load`,
`place_index` (a file the game goes on without), `telemetry_event` (an event the server would refuse
with all sent beside it), and, flying with a controller, `control_held`, `no_takeoff`, `crash_loop`
(core `controlWatch.ts`) and `known_setup_corrected` (the player turned round a stick of a setup the
game knew). All also show in the console, where `pnpm playthrough` fails on them.
**Downloads:** `download` once the menu shows and once a map can be flown (seconds waited, and what came
meanwhile), and `downloads` in a flight's `performance`: sums by kind of file, speed, first byte, what was kept, failed
or tried again; never an address. `platform/downloads.ts` counts from the browser's Resource Timing, and the
Cache API's files where they are found (`countKept`): code that keeps files there calls `countKept` and `fetching`.
Electron's Resource Timing leaves out `flight://`, so there the maps count as their answers end: fetch them with
`fetchAnswer`, or pass the answer through `answered`.
A new sort of file: add its path to `KINDS` in core `downloads.ts`. Files inside an app count apart (`app`).
**Crashes**, where a page can report nothing itself: each page on screen keeps a heartbeat in
localStorage, and the next page to start reports a stale one as `crash` (every browser).
Chrome and Edge also send their own crash report (`crash_oom`, `crash_unresponsive`) to
`POST /v1/reports`, named by the `Reporting-Endpoints` header (vite.config.ts; a release build
writes it into `_headers`), with breadcrumbs from `crashCrumb()` (screen, flight, graphics).
Those need a secure page: localhost or https, not a phone on the LAN over http.
See apps/server/README.md for queries and deploying.

**Bug reports** (`POST /v1/bugs`): the tab at the screen's left edge, or F9, wherever the build has an API (`platform/api.ts`; never with `?bench`). The path is the
same in dev, on the test server and for players: only the API's address and where it keeps files differ.
- `ui/BugReport.vue` is a Vue app of its own beside the game's (main.ts), so it works when the game's has failed. It pauses
  the game (`bugOpen`), shows a picture of the screen to draw on, and gives a number to name the report by (`1226-K7FQ2`). The player can add four files (pictures,
  saved flights, text); the text stays until it is sent.
- A report takes five pictures of the screen: "+ Picture from the game" closes the dialog, and F9, the tab or "Take the picture" adds the next one to the
  same report. `ui/BugPictures.vue` draws on them and takes them out; what is drawn stays apart (`DraftPicture.lines`) until it is sent.
- "Save draft" keeps a report on the device (`platform/bugDrafts.ts`, IndexedDB) and the game goes on; the number on the tab says how many there are, and
  `ui/BugDrafts.vue` opens, deletes and sends them, one or all. A draft has its number, and the log, flight, state and settings of the moment it was first
  kept; pictures added later have their own times (`info.pictures`). Room for 10 drafts, 100 MB together, a picture 1.6 MB: when full, or when the
  browser refuses, the dialog says so and stays open, and no draft is thrown out for another. "Send all" moves them to those that wait for the server, as many
  as there is room for (10); the others, and one the server refuses, stay drafts.
- `platform/bugReport.ts` gathers: the picture (`screenPicture.ts`: the 3D view's next frame, and the page over it), this page's
  log (`bugLog.ts`: the console and the game's events), the state of the game and the settings (`bugSources`, from App.vue), the
  device, the last minutes flown where the build has the flight log, and on a dev server the copy, the commit and the code not
  committed (`/dev-state`, apps/web/devState.ts). E-mail and password fields, and anything marked `data-private` (the account page's names and address), are blanked.
- A page that dies can send nothing, so every 5 s each page leaves its log, state and newest piece of flight on the device
  (`bugStore.ts`, IndexedDB; 1.5 ms on the Blackview, whose frames right after are no longer than others, 2026-12-26). A report takes those of the page before along, and after a crash or a fatal
  error the game asks for one beside the tab.
- Each is kept on the device until the server has it (the newest 10), and the dialog gives its number then, without waiting for the server. One that finds no server goes at the next start, when the
  device is online again, and is tried again while the game is open: after 30 s, then twice as long each time, to 10 minutes.
- "Contact me" is offered to a player who is signed in, unticked each time. Ticked, the report goes with the session (`apiSession`) and
  `contact: true`; the server takes the account from the session. One that waited goes so only while that same player is signed in
  (`bugContact.ts`; their id stays on the device), else without. Unticked, it goes without the session.
- The format is core `bugReport.ts`; the server's side is in apps/server/README.md, "Bug reports".

## Performance

The game must run on cheap devices (the target: DECISIONS.md, Rendering and performance, Target device).
Every view drawn is a camera pass, and the radio screen is a second one, so scene cost counts twice.
- **Fewer draw calls:** each mesh costs the script more than the GPU, however few its triangles. For
  anything new that is drawn (Frank, 2026-12-25):

  | New | How |
  | --- | --- |
  | One or a few (a hangar, a landmark) | Few materials; parts that stand still merged, one mesh a material. |
  | Many copies of one thing (lamps, cones, parked cars) | Thin instances: all copies in one draw (`render/tiles.ts`). |
  | Spread over a map (fences, power lines, bushes) | A mesh, or thin instances, per square of ground; dozens in sight at once: a batch, which binds their material once (`render/batch.ts`; for ten it gains nothing); and a distance past which none show. |

  Many kinds share one texture sheet and material: each material is a group of its own. What casts
  shadows is grouped by itself (`render/sceneryShade.ts`), as long as its material is shared. A batch
  is for what stands still; see-through things in one are not sorted among other see-through things.
- **Built a little each frame:** what is made for a tile that streams in (meshes, decoding a large file) is
  a job in `render/buildQueue.ts`. One of more than a few ms is a generator that yields every ms or so,
  with its loops in functions of their own, and puts what it made in the scene at the end, whole.
- **Static is frozen:** freeze world matrices of scenery and materials that never change.
- **Frames:** a scene is drawn with `drawFrames` (`render/frames.ts`), so that an error in one frame does not stop the picture for good.
- **No garbage per frame:** reuse vectors and viewports in the render loop.
- **Before adding detail:** textures packed as they load (`render/packPhoto.ts`), level of detail, and a view distance
  with fog to hide the cut.
- **Presets:** anything that trades looks for speed joins `PRESETS` in core `settings.ts`
  (low, medium, high, ultra). The first visit guesses from the device (`platform/device.ts`); an
  automatic preset steps down when the game averages under 40 fps for 20 s, sooner when far
  too slow (core `frameRateVerdict`, called from `app/useFrameTelemetry.ts`). It steps up when a
  minute of flight held a steady rate with clear room (core `autoPreset.ts` has the rule and its
  numbers), one preset at a time and only as the next flight loads, never in flight. A preset that
  failed is remembered on the device for the release (`platform/presetTrials.ts`, localStorage
  `f-light.presetTrials`; remove it to try again). Not in VR, with a frame-rate limit, or once the player chose.
- **Measured:** `pnpm bench` checks draw calls, triangles and texture memory against a baseline,
  compares commits and runs on phones and headsets (PERFORMANCE.md); `performance` telemetry
  events report the frame rate per device and preset, from the Android app with how hot the phone got.

## Windows, by keyboard and gamepad
`apps/web/src/ui/windows.ts` knows which windows are open and which is in front; the keyboard and the gamepad work that
one, never what is behind it.
- **A new window:** `v-window` on its root element, and nothing else: it gets the focus as it opens and gives it back as
  it closes, Tab stays inside, and with a standard gamepad the d-pad or left stick moves, A presses and B is Escape.
  So it must close, or go back, on Escape. A question inside a window takes its own `v-window`.
- **A window that shows what the controller does** (its setup, guided calibration): `v-window="{ checks: true }"`. Only the
  d-pad moves there, and A and B count only after it.
- **The layout editor** is a window while it is open, without a root element of its own (`startWindow`, `endWindow` in `ui/osd/Osd.vue`). Each element
  can take the focus; picked without a finger, it gets a slider for each way in the toolbar, as there is no dragging.
- **While a screen waits for a stick or button:** `listensToPad(() => waiting)`, and the gamepad moves nothing.
- **Moving** (`ui/controllerFocus.ts`) goes by where controls are on the screen and scrolls to them; left and right
  change a slider or a select. The strip along the bottom (`ui/BottomStrip.vue`: a new controller, the question about
  usage reports, a browser's known problems; one at a time, which one is App.vue's `stripAbout`) counts with the start menu,
  below it, not in flight, where the controller only flies. `app/usePadMenuNav.ts` reads the gamepad.
- Tests: `apps/web/test/windows.test.ts`, and the playthrough `screen windows`.

## Seams for later features
- **Multiplayer:** `Simulation` holds aircraft by id, takes controls per id, has no browser
  dependency. Plan for server-authoritative state sync; do not assume floating-point
  determinism across devices (no lockstep).
- **Missions:** subscribe to `Simulation.on` and read state; new triggers (gates, rescue
  zones) become new events. Core `mission/`: versioned mission JSON (`parseMission`, the map's
  frame) and `MissionRunner`, with takeoff, landing (in a zone, slow enough), zone (held, slow
  enough), gate, pursuit (a moving target) and manoeuvre (loop, roll, steep turn) triggers. A kind of
  aircraft can have its own start, objectives and time limit (`variants`, `missionFor`): the full-size
  airplane flies from the main runway. A mission may have levels (`levels`, easiest first; each
  changes the start, objectives or time limit, with its own `variants` last), picked on the mission's
  screen; their names are `t.missions[id].levels`. An `engineFailure` with a `runway` (the strip
  glided back to) has the runner call the flaps (`flapCalls.ts`): once for each notch, on the
  runway's line, only when the runway is made with that notch out, by the aircraft's glide ratios
  (`wing.flap.glide`; none, no calls). The game shows them on the Easy and Trainer levels. `missionFlights.test.ts` flies every mission with
  every aircraft it offers, at every assist level (every level of the engine-failure one, also from
  15% lower and higher): run it after changing a mission, an aircraft or a flight model.
- **Races:** `RaceRunner` (core `race/`) holds pilots by id and times in sim time, so a
  multiplayer room can hold the results. Tracks are versioned JSON per map; the track builder
  and map editor change them only through pure, undoable edit operations in core
  (`editor/edits.ts`). See RACING.md.
- **Account sync:** the web profile store syncs with Workers and D1; better-auth handles
  sessions. Use version and updatedAt for migrations and conflicts. Usage reports stay
  anonymous: never save or send an install ID with an account, except in a bug report with "Contact me" ticked. Target invariants ([account work](todo/accounts.md)):
  - Explicit signed-in linking preserves the canonical handle and display name.
  - Keep graphics and flight settings local, scope touch and OSD by form factor and
    distinguish controller calibrations by platform and transport. Opt-out overrides recency.
  - On sign-out stop pending sync and remove local account state before returning to guest play.
- **Game accounts & achievements:** `packages/core/src/achievements.ts`, `progress.ts` and
  `gameAccount.ts` hold canonical achievement IDs (with optional `platformIds` per store in
  `data/tutorials.json`), offline-first `Profile.progress` with monotonic `mergeProgress`,
  and the `GameAccountBridge` interface (`syncAchievements`). Web uses a no-op stub in
  `apps/web/src/platform/gameAccount.ts` until Steam, Google Play Games or Game Center bridges
  are wired in.
- **Controllers:** setups, rigs, suggestions and calibration: [CONTROLLERS.md](CONTROLLERS.md).
  Known controllers, layouts, mappings per browser and known issues: [CONTROLLER_DB.md](CONTROLLER_DB.md)
  (`packages/core/src/controllers/`, kept on the server, shipped as data).
- **Aircraft catalogue:** `packages/core/src/aircraft.ts` lists aircraft by category with spec,
  flight params and box-model look; names live in the locales under `aircraft.<id>`. An entry
  without `flight`, or a flight mode not in `AVAILABLE_MODES`, shows as coming soon.
- **Aircraft:** a new flight model implements `FlightModel` (FLIGHT_MODEL.md).
- **Controls beyond the sticks:** aircraft read aux functions by name (`AUX_CONTROLS` in
  core `input.ts`), never by channel; see CONTROLLERS.md, Functions.
