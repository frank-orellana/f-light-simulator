# Architecture

| Folder | Holds | May depend on |
|---|---|---|
| `src/core` | simulation, physics, input maths, profile types | nothing (no DOM, Vue, Babylon) |
| `src/platform` | storage, keyboard, device detection | core |
| `src/render` | Babylon scene, reads state only | core |
| `src/i18n` | locales, via simple-i18n-ts | |
| `src/ui` + `App.vue` | Vue components and wiring | all of the above |

## Seams for later features (not built yet)
- **Multiplayer:** `Simulation` holds aircraft by id, takes controls per id, has no browser
  dependency. Plan for server-authoritative state sync; do not assume floating-point
  determinism across devices (no lockstep).
- **Missions:** subscribe to `Simulation.on` and read state. New triggers (gates, rescue
  zones) become new events.
- **Account sync:** implement `ProfileStore` against a backend. `version` and `updatedAt`
  are there for migrations and conflicts.
- **Controller types:** `Profile.controllers` stores `{ type, name?, mapping? }` per controller id.
  `describeController` guesses type, name and vendor from the Gamepad id; the guided
  calibration is generic, with the radio animation shown only for `radio`.
- **Aircraft catalogue:** `src/core/aircraft.ts` lists aircraft by category with spec,
  flight params and box-model look; names live in the locales under `aircraft.<id>`. An entry
  without `flight` shows as coming soon. Flight modes other than those in `AVAILABLE_MODES`
  likewise.
- **Aircraft:** implement `FlightModel` (JSBSim adapter next). Helicopters may need more
  than the four current controls (collective curve, switches).
