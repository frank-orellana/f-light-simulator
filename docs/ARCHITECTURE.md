# Architecture

| Folder | Holds | May depend on |
|---|---|---|
| `packages/core` | simulation, game rules (`session.ts`), physics, input maths, profile types, telemetry contract | nothing (no DOM, Vue, Babylon, Cloudflare) |
| `apps/web/src/platform` | storage, keyboard, device detection, telemetry sender | core |
| `apps/web/src/render` | Babylon scene, reads state only | core |
| `apps/web/src/i18n` | locales, via simple-i18n-ts | |
| `apps/web/src/ui` + `App.vue` | Vue components and wiring; shows state, sends input, no game rules | all of the above |
| `apps/server` | API (Hono on Cloudflare Workers, D1) | core |
| `tools` | build-time generators, run by hand: `pnpm models` (aircraft GLBs, Blender: `airplane.py`, `quad.py`), `pnpm --filter @f-light/tools ground` (maps' aerial photos) and `features` (buildings from footprints into core data, trees from land cover), `pnpm terrain` (maps' ground heights) and `pnpm world-terrain` (the world's terrain tiles around a place; see TERRAIN.md); downloads cached in `tools/.cache` | core |

`@f-light/core` is source-only: `import { x } from '@f-light/core/input'` resolves to
`packages/core/src/input.ts`; Vite and wrangler bundle it.

**Controllers** are a main feature: types, input kinds, mapping inputs to functions, best
guesses and setup are in [CONTROLLERS.md](CONTROLLERS.md).

**Training mode** (lesson runner, pursuit orb, 5-track curriculum, and the HTML vs 3D/WebXR
boundary) is specified in [TRAINING.md](TRAINING.md).

## Server
Routers in `apps/server/src/routes/` take `Stores` (interfaces in `src/stores/`); only
`src/index.ts` and `src/d1/` know Cloudflare, so moving to Node/Postgres replaces those.
See apps/server/README.md for adding an endpoint.
In dev, the web app calls `/api/*`, which Vite proxies to `wrangler dev` on :8787.
**Telemetry** (`POST /v1/events`): anonymous, opt-out in the menu, install id is a random
UUID per browser. Events: `controller_seen`, `controller_saved` (type, name, channel
layout), `session_start`, and `error` (level warning/error/fatal, code, message, coarse
browser and GPU), which the server stores in its own `errors` table. Report errors with
`reportError()` in `apps/web/src/platform/telemetry.ts`. `platform/errors.ts` reports uncaught
errors (codes `uncaught`, `unhandled_rejection`, `vue`); others in use: `shader_compile`,
`profile_load`, `profile_save`. See apps/server/README.md for queries and deploying.

## Performance

The game must run on old phones (a 2019 budget phone is the reference). Every view drawn is
a camera pass, and the radio screen is a second one, so scene cost counts twice.
- **Fewer draw calls:** merge static meshes that share a material (the runway poles are one
  mesh); use thin instances for repeated objects (trees, buildings).
- **Static is frozen:** freeze world matrices of scenery and materials that never change.
- **No garbage per frame:** reuse vectors and viewports in the render loop.
- **Before adding detail:** compressed textures (KTX2), level of detail, and a view distance
  with fog to hide the cut.
- **Presets:** anything that trades looks for speed joins `PRESETS` in core `settings.ts`
  (low, medium, high). The first visit guesses from the device (`platform/device.ts`); an
  automatic preset steps down when the game averages under 40 fps for 20 s (`App.vue`).
- **Measured:** `performance` telemetry events report the frame rate per device and preset.

## Seams for later features (not built yet)
- **Multiplayer:** `Simulation` holds aircraft by id, takes controls per id, has no browser
  dependency. Plan for server-authoritative state sync; do not assume floating-point
  determinism across devices (no lockstep).
- **Missions:** subscribe to `Simulation.on` and read state. New triggers (gates, rescue
  zones) become new events.
- **Account sync:** implement `ProfileStore` against the server (planned: better-auth on
  Workers + D1). `version` and `updatedAt` are there for migrations and conflicts. Signing in
  links the telemetry install id to the account.
- **Game accounts & achievements:** `packages/core/src/achievements.ts`, `progress.ts` and
  `gameAccount.ts` hold canonical achievement IDs (with optional `platformIds` per store in
  `data/tutorials.json`), offline-first `Profile.progress` with monotonic `mergeProgress`,
  and the `GameAccountBridge` interface (`syncAchievements`). Web uses a no-op stub in
  `apps/web/src/platform/gameAccount.ts` until Steam, Google Play Games or Game Center bridges
  are wired in.
- **Controller config database:** `controller_saved` events carry channel layouts per
  controller key (with d-pad, split and stepping details and a rounded rest), plus what the
  channels depend on: the browser's id string, coarse browser and OS, standard mapping or not,
  axis and button counts. Cable and Bluetooth usually show as different ids. Once enough
  installs agree for the same key, browser and OS, serve a default layout so a known
  controller only needs a quick range sweep. It would replace `PRODUCTS` in `controllerInfo.ts`.
- **Controller types:** `Profile.controllers` stores `{ type, name?, mapping? }` per controller id.
  `describeController` guesses type, name and vendor from the Gamepad id; the guided
  calibration is generic, with the radio animation shown only for `radio`.
- **Aircraft catalogue:** `packages/core/src/aircraft.ts` lists aircraft by category with spec,
  flight params and box-model look; names live in the locales under `aircraft.<id>`. An entry
  without `flight` shows as coming soon. Flight modes other than those in `AVAILABLE_MODES`
  likewise.
- **Aircraft:** implement `FlightModel` (JSBSim adapter next).
- **Controls beyond the sticks:** `Controls.aux` holds named functions (`AUX_CONTROLS` in
  `packages/core/src/input.ts`: collective, flaps, gear, flightMode, arm), each a lever (0..1)
  or a switch (a position). Aircraft read them by name, never by channel; a `Mapping` binds
  them to raw channels like the sticks. Add a function there rather than a channel number.
