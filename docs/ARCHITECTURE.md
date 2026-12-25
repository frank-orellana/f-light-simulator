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
| `apps/desktop` | Electron main process, Windows packaging and flight test | built web game, local Worker in development, shared Playwright flight |
| `apps/server` | API (Hono on Cloudflare Workers, D1) | core |
| `apps/tools/race-track-builder` | track builder and model editor, a dev tool (RACING.md, MODELS.md): panels, gizmos, picking; [drafts and releases](CONTENT_RELEASES.md) through its Vite dev server | core, `apps/web/src` by path (renderer, places); local translations |
| `apps/tools/virtual-controller` | a Pico 2 W posing as a USB radio, and the tests played with it (TOOLS.md, Virtual controller) | core, `apps/web/e2e` by path; `apps/tools/game-controllers`, served to test it |
| `apps/tools/game-controllers` | controller manager, a dev tool (CONTROLLER_DB.md): edits, captures and ships the controller database through the server's API | core, `apps/web/src` by path (VR board); local translations |
| `apps/tools/geodata` | place and terrain data tools (`pnpm build-place <ICAO>`, `pnpm world-terrain`; see TERRAIN.md) | core |
| `apps/tools/asset-pipeline` | build-time generators, run by hand: `pnpm models` (aircraft GLBs from their model files; Blender takes the menu pictures), `pnpm trees` (tree models and impostors, Blender: `trees.py`; TREES.md); `brand/` checks the build for forbidden brand terms | core |

`@f-light/core` is source-only: `import { x } from '@f-light/core/input'` resolves to
`packages/core/src/input.ts`; Vite and wrangler bundle it.

**Controllers** are a main feature: types, input kinds, mapping inputs to functions, best
guesses and setup are in [CONTROLLERS.md](CONTROLLERS.md).

**Training mode** (lesson runner, pursuit orb, 5-track curriculum, and the HTML vs 3D/WebXR
boundary) is specified in [TRAINING.md](TRAINING.md).

**Race mode** (gate kinds, tracks as JSON, the race runner and its timing, the track builder,
the map editor and indoor maps) is planned in [RACING.md](RACING.md). Gate geometry is shared
with training (core `gates.ts`), as are the neon materials (`render/neon.ts`).

## Server
Routers in `apps/server/src/routes/` take `Stores` (interfaces in `src/stores/`); only
`src/index.ts` and `src/d1/` know Cloudflare, so moving to Node/Postgres replaces those.
See apps/server/README.md for adding an endpoint.
In dev, the web app calls `/api/*`, which Vite proxies to `wrangler dev` on :8787, one shared
by every copy of the repo on the computer (`API_PORT` for a copy's own; apps/server/README.md).
**Telemetry** (`POST /v1/events`): anonymous, opt-out in the menu, install id is a random
UUID per browser. Events: `controller_seen`, `controller_saved` (type, name, channel
layout), `session_start`, and `error` (level warning/error/fatal, code, message, coarse
browser and GPU), which the server stores in its own `errors` table. Report errors with
`reportError()` in `apps/web/src/platform/telemetry.ts`. `platform/errors.ts` reports uncaught
errors (codes `uncaught`, `unhandled_rejection`, `vue`); others in use: `shader_compile`,
`profile_load`, `profile_save`, `load_stuck` (a model still loading after 30 s).
Some faults raise no error, so the game looks for them: `flight_start` and `flight_start_slow` (Fly
led nowhere, or took 30 s), `flight_not_finite` (a position that is no number; the aircraft is put
back), `setting_not_kept` (a new setting `migrateProfile` does not know), `asset_load`, `place_load`,
`place_index` (a file the game goes on without), `telemetry_event` (an event the server would refuse
with all sent beside it), and, flying with a controller, `control_held`, `no_takeoff`, `crash_loop`
(core `controlWatch.ts`) and `known_setup_corrected` (the player turned round a stick of a setup the
game knew). All also show in the console, where `pnpm playthrough` fails on them.
**Crashes**, where a page can report nothing itself: each page on screen keeps a heartbeat in
localStorage, and the next page to start reports a stale one as `crash` (every browser).
Chrome and Edge also send their own crash report (`crash_oom`, `crash_unresponsive`) to
`POST /v1/reports`, named by the `Reporting-Endpoints` header (vite.config.ts; a release build
writes it into `_headers`), with breadcrumbs from `crashCrumb()` (screen, flight, graphics).
Those need a secure page: localhost or https, not a phone on the LAN over http.
See apps/server/README.md for queries and deploying.

## Performance

The game must run on old phones (a 2019 budget phone is the reference). Every view drawn is
a camera pass, and the radio screen is a second one, so scene cost counts twice.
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
- **No garbage per frame:** reuse vectors and viewports in the render loop.
- **Before adding detail:** compressed textures (KTX2), level of detail, and a view distance
  with fog to hide the cut.
- **Presets:** anything that trades looks for speed joins `PRESETS` in core `settings.ts`
  (low, medium, high). The first visit guesses from the device (`platform/device.ts`); an
  automatic preset steps down when the game averages under 40 fps for 20 s, sooner when far
  too slow (core `frameRateVerdict`, called from `App.vue`).
- **Measured:** `pnpm bench` checks draw calls, triangles and texture memory against a baseline,
  compares commits and runs on phones and headsets (PERFORMANCE.md); `performance` telemetry
  events report the frame rate per device and preset.

## Seams for later features (not built yet)
- **Multiplayer:** `Simulation` holds aircraft by id, takes controls per id, has no browser
  dependency. Plan for server-authoritative state sync; do not assume floating-point
  determinism across devices (no lockstep).
- **Missions:** subscribe to `Simulation.on` and read state. New triggers (gates, rescue
  zones) become new events. Core `mission/`: versioned mission JSON (`parseMission`, the map's
  frame) and `MissionRunner`, with takeoff, landing (in a zone, slow enough), zone (held, slow
  enough), gate, pursuit (a moving target) and manoeuvre (loop, roll) triggers; nothing in the
  game plays missions yet.
- **Races:** `RaceRunner` (core `race/`) holds pilots by id and times in sim time, so a
  multiplayer room can hold the results. Tracks are versioned JSON per map; the track builder
  and map editor (`apps/tools/race-track-builder`, a subproject like geodata) change them only through pure, undoable edit
  operations in core (`editor/edits.ts`). See RACING.md.
- **Account sync:** the web profile store syncs with Workers and D1. better-auth handles
  sessions. Use version and updatedAt for migrations and conflicts. Link the telemetry
  install ID only with telemetry enabled. [Account work](todo/accounts.md)
  tracks these target invariants:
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
- **Controllers:** community default setups, built-in setups, rigs, suggestions and guided
  calibration for every type: see [CONTROLLERS.md](CONTROLLERS.md). Known controllers,
  their inputs, layouts, mappings per browser and known issues: [CONTROLLER_DB.md](CONTROLLER_DB.md)
  (`packages/core/src/controllers/`, kept on the server, shipped as data).
- **Aircraft catalogue:** `packages/core/src/aircraft.ts` lists aircraft by category with spec,
  flight params and box-model look; names live in the locales under `aircraft.<id>`. An entry
  without `flight` shows as coming soon. Flight modes other than those in `AVAILABLE_MODES`
  likewise.
- **Aircraft:** implement `FlightModel` (JSBSim adapter next).
- **Controls beyond the sticks:** aircraft read aux functions by name (`AUX_CONTROLS` in
  core `input.ts`), never by channel; see CONTROLLERS.md, Functions.
